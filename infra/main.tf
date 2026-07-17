data "google_project" "current" {}

locals {
  job_path     = "/api/jobs/daily-report"
  job_audience = "https://${var.domain}${local.job_path}"
}

# ---------- APIs ----------
resource "google_project_service" "apis" {
  for_each = toset([
    "run.googleapis.com",
    "firestore.googleapis.com",
    "aiplatform.googleapis.com",
    "artifactregistry.googleapis.com",
    "cloudbuild.googleapis.com",
    "compute.googleapis.com",
    "iap.googleapis.com",
    "cloudscheduler.googleapis.com",
    "secretmanager.googleapis.com",
  ])
  service            = each.value
  disable_on_destroy = false
}

# IAP 服务代理不会自动创建（新项目坑：缺它时 /admin 报 "IAP service account is not provisioned"）
resource "google_project_service_identity" "iap" {
  provider = google-beta
  service  = "iap.googleapis.com"

  depends_on = [google_project_service.apis]
}

# ---------- 身份（零 SA Key，全程 ADC） ----------
resource "google_service_account" "runtime" {
  account_id   = "agentl-runtime"
  display_name = "AgentL Cloud Run runtime"
}

resource "google_project_iam_member" "runtime_vertex" {
  project = var.project_id
  role    = "roles/aiplatform.user"
  member  = "serviceAccount:${google_service_account.runtime.email}"
}

resource "google_project_iam_member" "runtime_firestore" {
  project = var.project_id
  role    = "roles/datastore.user"
  member  = "serviceAccount:${google_service_account.runtime.email}"
}

resource "google_service_account" "scheduler" {
  account_id   = "agentl-scheduler"
  display_name = "AgentL daily-report scheduler (OIDC identity)"
}

# ---------- 数据层 ----------
resource "google_firestore_database" "default" {
  name        = "(default)"
  location_id = var.region
  type        = "FIRESTORE_NATIVE"
  depends_on  = [google_project_service.apis]
}

# C 端按昵称隔离会话列表：where(userName)+orderBy(lastActiveAt desc) 需要复合索引
resource "google_firestore_index" "conversations_by_user" {
  database   = google_firestore_database.default.name
  collection = "conversations"

  fields {
    field_path = "userName"
    order      = "ASCENDING"
  }
  fields {
    field_path = "lastActiveAt"
    order      = "DESCENDING"
  }
}

# RPM 分钟碎片文档 TTL 自动清理（架构 §3）
resource "google_firestore_field" "rpm_ttl" {
  database   = google_firestore_database.default.name
  collection = "usage_rpm"
  field      = "expireAt"
  ttl_config {}
}

resource "google_storage_bucket" "uploads" {
  name                        = "${var.project_id}-agentl-uploads"
  location                    = upper(var.region)
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
}

# 上传桶仅运行时 SA 可读写（架构 §4.5 泄漏面收敛）
resource "google_storage_bucket_iam_member" "uploads_runtime" {
  bucket = google_storage_bucket.uploads.name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${google_service_account.runtime.email}"
}

resource "google_artifact_registry_repository" "agentl" {
  repository_id = "agentl"
  location      = var.region
  format        = "DOCKER"
  depends_on    = [google_project_service.apis]
}

# ---------- Cloud Run ----------
resource "google_cloud_run_v2_service" "agentl" {
  name     = "agentl"
  location = var.region
  ingress  = "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"

  # 公开路径靠 LB+Armor+应用层限流；invoker IAM 关闭以兼容组织的 DRS 策略
  invoker_iam_disabled = true

  template {
    service_account = google_service_account.runtime.email
    scaling {
      min_instance_count = 0
      max_instance_count = var.max_instances
    }
    timeout = "300s"
    containers {
      image = var.image
      resources {
        limits = { cpu = "1", memory = "1Gi" }
      }
      dynamic "env" {
        for_each = {
          GOOGLE_CLOUD_PROJECT   = var.project_id
          AGENTL_VERTEX_LOCATION = "global"
          AGENTL_STORE           = "firestore"
          AGENTL_DB_ID           = "(default)"
          AGENTL_LLM             = "vertex"
          AGENTL_ADMIN_MODE      = "iap"
          AGENTL_IAP_AUDIENCE    = var.iap_audience
          AGENTL_UPLOAD_BUCKET   = google_storage_bucket.uploads.name
          AGENTL_JOB_AUDIENCE    = local.job_audience
          AGENTL_SCHEDULER_SA    = google_service_account.scheduler.email
        }
        content {
          name  = env.key
          value = env.value
        }
      }
    }
  }
  depends_on = [google_project_service.apis]
}

# ---------- 接入层：独立 LB + 独立 IP ----------
resource "google_compute_global_address" "lb_ip" {
  name = "agentl-lb-ip"
}

resource "google_compute_region_network_endpoint_group" "agentl" {
  name                  = "agentl-neg"
  region                = var.region
  network_endpoint_type = "SERVERLESS"
  cloud_run {
    service = google_cloud_run_v2_service.agentl.name
  }
}

# Cloud Armor：公开路径的每 IP 限速（纵深防御第一层）
resource "google_compute_security_policy" "public" {
  name = "agentl-public-armor"

  rule {
    priority = 1000
    action   = "throttle"
    match {
      versioned_expr = "SRC_IPS_V1"
      config { src_ip_ranges = ["*"] }
    }
    rate_limit_options {
      conform_action = "allow"
      exceed_action  = "deny(429)"
      enforce_on_key = "IP"
      rate_limit_threshold {
        count        = 120
        interval_sec = 60
      }
    }
  }

  rule {
    priority = 2147483647
    action   = "allow"
    match {
      versioned_expr = "SRC_IPS_V1"
      config { src_ip_ranges = ["*"] }
    }
    description = "default allow"
  }
}

# 公开后端（客户 Chat）：Armor 挂这里
resource "google_compute_backend_service" "public" {
  name                  = "agentl-public"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  protocol              = "HTTPS"
  security_policy       = google_compute_security_policy.public.id
  backend {
    group = google_compute_region_network_endpoint_group.agentl.id
  }
}

# Admin 后端（/admin/* 与 /api/admin/*）：IAP（Google 托管 OAuth client）
resource "google_compute_backend_service" "admin" {
  name                  = "agentl-admin"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  protocol              = "HTTPS"
  backend {
    group = google_compute_region_network_endpoint_group.agentl.id
  }
  iap {
    enabled = true
  }
}

resource "google_iap_web_backend_service_iam_member" "admin_access" {
  web_backend_service = google_compute_backend_service.admin.name
  role                = "roles/iap.httpsResourceAccessor"
  member              = var.admin_member
}

resource "google_compute_url_map" "agentl" {
  name            = "agentl-urlmap"
  default_service = google_compute_backend_service.public.id

  host_rule {
    hosts        = [var.domain]
    path_matcher = "main"
  }

  path_matcher {
    name            = "main"
    default_service = google_compute_backend_service.public.id
    path_rule {
      paths   = ["/admin", "/admin/*", "/api/admin/*"]
      service = google_compute_backend_service.admin.id
    }
  }
}

resource "google_compute_managed_ssl_certificate" "agentl" {
  name = "agentl-cert"
  managed {
    domains = [var.domain]
  }
}

resource "google_compute_target_https_proxy" "agentl" {
  name             = "agentl-https-proxy"
  url_map          = google_compute_url_map.agentl.id
  ssl_certificates = [google_compute_managed_ssl_certificate.agentl.id]
}

resource "google_compute_global_forwarding_rule" "https" {
  name                  = "agentl-https"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  ip_address            = google_compute_global_address.lb_ip.address
  port_range            = "443"
  target                = google_compute_target_https_proxy.agentl.id
}

# HTTP → HTTPS 301
resource "google_compute_url_map" "redirect" {
  name = "agentl-http-redirect"
  default_url_redirect {
    https_redirect         = true
    redirect_response_code = "MOVED_PERMANENTLY_DEFAULT"
    strip_query            = false
  }
}

resource "google_compute_target_http_proxy" "redirect" {
  name    = "agentl-http-proxy"
  url_map = google_compute_url_map.redirect.id
}

resource "google_compute_global_forwarding_rule" "http" {
  name                  = "agentl-http"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  ip_address            = google_compute_global_address.lb_ip.address
  port_range            = "80"
  target                = google_compute_target_http_proxy.redirect.id
}

# ---------- DNS（可选：zone 不在 Cloud DNS 时留空 dns_project_id，手动加 A 记录） ----------
resource "google_dns_record_set" "agentl" {
  count        = var.dns_project_id == "" ? 0 : 1
  project      = var.dns_project_id
  managed_zone = var.dns_zone_name
  name         = "${var.domain}."
  type         = "A"
  ttl          = 300
  rrdatas      = [google_compute_global_address.lb_ip.address]
}

# ---------- 每日报告 Scheduler（OIDC） ----------
resource "google_cloud_scheduler_job" "daily_report" {
  name             = "agentl-daily-report"
  region           = var.region
  schedule         = var.report_schedule
  time_zone        = var.report_time_zone
  attempt_deadline = "320s"

  retry_config {
    retry_count = 2
  }

  http_target {
    http_method = "POST"
    uri         = local.job_audience
    oidc_token {
      service_account_email = google_service_account.scheduler.email
      audience              = local.job_audience
    }
  }
  depends_on = [google_project_service.apis]
}
