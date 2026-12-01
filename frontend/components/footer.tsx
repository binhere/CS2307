import Link from "next/link"
import { Logo } from "@/components/header"

const FOOTER_LINKS = [
  { href: "/", label: "Tìm nhà" },
  { href: "/tim-kiem-chuyen-sau", label: "Tư vấn AI" },
  { href: "/dang-tin", label: "Đăng tin" },
  { href: "/cai-dat-ai", label: "Cài đặt AI" },
  { href: "/du-lieu", label: "Dữ liệu" },
]

/**
 * Site footer: logo, description, links to the main areas and the disclaimer.
 * @returns the footer element.
 */
export function Footer() {
  return (
    <footer className="border-t border-border bg-card mt-12">
      <div className="container mx-auto px-4 py-8 flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
        <div className="space-y-2">
          <Logo />
          <p className="text-sm text-muted-foreground max-w-md">
            Tìm kiếm và nhận tư vấn bất động sản tại TP.HCM với trợ lý AI dựa trên dữ liệu tin đăng và tiện ích khu vực.
          </p>
        </div>
        <nav aria-label="Liên kết chân trang" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
          {FOOTER_LINKS.map(({ href, label }) => (
            <Link key={href} href={href} className="inline-flex min-h-6 items-center hover:text-foreground transition-colors">
              {label}
            </Link>
          ))}
        </nav>
      </div>
      <div className="border-t border-border">
        <p className="container mx-auto px-4 py-4 text-xs text-muted-foreground">
          © {new Date().getFullYear()} BATDONGSAN AI. Thông tin chỉ mang tính tham khảo.
        </p>
      </div>
    </footer>
  )
}
