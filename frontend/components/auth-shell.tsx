import Link from "next/link"
import { ArrowLeft, CheckCircle2 } from "lucide-react"
import { Logo } from "@/components/header"

const BENEFITS = [
  "Lưu lịch sử trò chuyện với trợ lý AI",
  "Lưu tin và nhận gợi ý cá nhân hóa",
  "Tiếp tục tư vấn trên mọi thiết bị",
]

interface AuthShellProps {
  title: string
  subtitle: string
  children: React.ReactNode
  footer: React.ReactNode
  /** The safe path to return to (the page's validated `next`); the home page when absent. */
  backHref?: string | null
}

/**
 * The page frame shared by sign-in and sign-up: a benefits panel, the brand, a back link, and the
 * form inside the page's main landmark (the skip link targets it) so the page's h1 is its first heading.
 * @param props.title - the page's h1.
 * @param props.subtitle - one line under the h1.
 * @param props.children - the form.
 * @param props.footer - the line under the form, e.g. the link to the other page.
 * @param props.backHref - where "Quay lại" goes; "/" when absent.
 * @returns the page element.
 */
export function AuthShell({ title, subtitle, children, footer, backHref }: AuthShellProps) {
  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-2">
      {/* In the dark theme the teal action colour is light, so the panel takes the dark tint instead of
          filling half the screen with it. */}
      <div className="relative hidden overflow-hidden bg-primary p-12 text-primary-foreground dark:bg-secondary dark:text-secondary-foreground lg:flex lg:flex-col lg:justify-center">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.08] [background-image:radial-gradient(circle_at_1px_1px,currentColor_1px,transparent_0)] [background-size:22px_22px]"
        />
        <div className="relative max-w-md">
          <p className="text-3xl font-bold tracking-tight text-balance">Tư vấn bất động sản thông minh cho người mua nhà</p>
          <ul className="mt-8 space-y-3">
            {BENEFITS.map((item) => (
              <li key={item} className="flex items-center gap-3 text-primary-foreground/90 dark:text-secondary-foreground/90">
                <CheckCircle2 className="h-5 w-5 flex-shrink-0" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="flex flex-col px-4 py-8 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Logo />
          <Link href={backHref ?? "/"} className="inline-flex min-h-6 items-center gap-1 rounded text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ArrowLeft className="h-4 w-4" aria-hidden />Quay lại
          </Link>
        </div>
        <main id="main-content" className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-sm">
            <h1 className="text-2xl font-bold text-foreground">{title}</h1>
            <p className="mt-1 mb-6 text-sm text-muted-foreground">{subtitle}</p>
            {children}
            <p className="mt-6 text-center text-sm text-muted-foreground">{footer}</p>
          </div>
        </main>
      </div>
    </div>
  )
}
