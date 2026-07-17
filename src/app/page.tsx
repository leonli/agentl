/** 根路径不暴露任何入口信息（客户入口是不可猜 URL，admin 走 /admin + IAP）。 */
export default function Home() {
  return (
    <main className="flex min-h-screen items-center justify-center">
      <div className="text-center">
        <h1 className="text-3xl font-bold text-[#174ea6]">
          Agent<span className="text-[#1a73e8]">L</span>
        </h1>
        <p className="mt-2 text-sm text-[#5f6368]">Cloud architecture consulting, by invitation.</p>
      </div>
    </main>
  )
}
