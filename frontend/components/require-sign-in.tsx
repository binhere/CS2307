"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect } from "react"
import { useAuth } from "@/lib/auth-context"

/**
 * Shows a page's content only to a signed-in visitor and sends anyone else to the sign-in page,
 * which brings them back afterwards through `next`. The backend still checks the token on every
 * request; this only spares visitors a page of failed requests.
 * @param props.returnPath - this page's path, passed to the sign-in page as `next`.
 * @param props.children - the content that needs an account.
 * @returns the children for a signed-in visitor, otherwise a short status line.
 */
export function RequireSignIn({ returnPath, children }: { returnPath: string; children: React.ReactNode }) {
  const { user, loading } = useAuth()
  const router = useRouter()
  const signInHref = `/dang-nhap?next=${encodeURIComponent(returnPath)}`

  useEffect(() => {
    if (!loading && !user) router.replace(signInHref)
  }, [loading, user, router, signInHref])

  if (user) return <>{children}</>
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {loading ? "Đang kiểm tra đăng nhập…" : (
        <>
          Vui lòng{" "}
          <Link href={signInHref} className="font-medium text-primary underline-offset-4 hover:underline">đăng nhập</Link>
          {" "}để xem trang này.
        </>
      )}
    </p>
  )
}
