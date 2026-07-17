output "lb_ip" {
  value = google_compute_global_address.lb_ip.address
}

output "url" {
  value = "https://${var.domain}"
}

# 二段式 apply 用：terraform apply -var iap_audience=$(terraform output -raw iap_audience)
output "iap_audience" {
  value = "/projects/${data.google_project.current.number}/global/backendServices/${google_compute_backend_service.admin.generated_id}"
}

output "cert_status_hint" {
  value = "证书签发依赖 DNS A 记录生效,首次部署后约 15-60 分钟;查看: gcloud compute ssl-certificates describe agentl-cert"
}
