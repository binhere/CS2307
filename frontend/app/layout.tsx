import type { Metadata } from 'next'
import { Be_Vietnam_Pro } from 'next/font/google'
import { CompareTray } from '@/components/compare-tray'
import { AuthProvider } from '@/lib/auth-context'
import { buildThemeScript } from '@/lib/theme'
import './globals.css'

// Built once per server start; the script itself reads the visitor's choice in the browser.
const THEME_SCRIPT = buildThemeScript()

// Be Vietnam Pro is designed for Vietnamese diacritics, which Latin-only fonts render with fallbacks.
const beVietnam = Be_Vietnam_Pro({
  subsets: ['vietnamese', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-be-vietnam',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'BATDONGSAN AI - Tư vấn bất động sản thông minh',
  description: 'Tìm nhà và nhận tư vấn bất động sản TP.HCM với trợ lý AI',
  icons: {
    icon: [
      {
        url: '/icon-light-32x32.png',
        media: '(prefers-color-scheme: light)',
      },
      {
        url: '/icon-dark-32x32.png',
        media: '(prefers-color-scheme: dark)',
      },
      {
        url: '/icon.svg',
        type: 'image/svg+xml',
      },
    ],
    apple: '/apple-icon.png',
  },
}

/**
 * The document shell of every page: fonts, the theme script, the skip link, the auth context and
 * the compare tray (which shows itself only on the card pages).
 * @param props.children - the page.
 * @returns the <html> element.
 */
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    // The theme script adds the `dark` class to <html> before React hydrates, so the server's
    // class list differs from the browser's on purpose.
    <html lang="vi" className={beVietnam.variable} suppressHydrationWarning>
      <head>
        {/* Runs before the first paint, so the page never flashes the wrong theme (lib/theme.ts). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="font-sans antialiased">
        <a
          href="#main-content"
          className="sr-only fixed left-2 top-2 z-50 rounded-md bg-card px-4 py-2 text-sm font-medium text-foreground focus:not-sr-only focus-visible:ring-2 focus-visible:ring-ring"
        >
          Chuyển đến nội dung chính
        </a>
        <AuthProvider>
          {children}
          <CompareTray />
        </AuthProvider>
      </body>
    </html>
  )
}
