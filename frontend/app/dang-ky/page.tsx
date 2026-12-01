"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useAuth } from "@/lib/auth-context"
import { AuthShell } from "@/components/auth-shell"
import { safeRedirectPath } from "@/lib/listing-submission"

/**
 * Sign-up page: a safe `next` path, when present, is where the visitor goes after signing up, where
 * "Quay lại" leads, and what the sign-in link carries on.
 * @returns the page wrapped in the Suspense boundary that useSearchParams needs.
 */
export default function RegisterPage() {
  return (
    <Suspense fallback={null}>
      <RegisterContent />
    </Suspense>
  )
}

/**
 * The sign-up form and its frame.
 * @returns the page element.
 */
function RegisterContent() {
  const { register } = useAuth()
  const router = useRouter()
  const next = safeRedirectPath(useSearchParams().get("next"))
  const nextQuery = next ? `?next=${encodeURIComponent(next)}` : ""
  const [username, setUsername] = useState("")
  const [displayName, setDisplayName] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      await register(username.trim(), password, displayName.trim() || undefined)
      router.push(next ?? "/")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Đăng ký thất bại")
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell
      title="Tạo tài khoản"
      subtitle="Chỉ cần tên đăng nhập và mật khẩu."
      backHref={next}
      footer={<>Đã có tài khoản? <Link href={`/dang-nhap${nextQuery}`} className="inline-flex min-h-6 items-center font-medium text-primary hover:underline">Đăng nhập</Link></>}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block">
          <span className="text-sm font-medium text-foreground">Tên đăng nhập</span>
          <Input
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="mt-1.5 h-11"
            autoFocus
            required
          />
        </label>
        <label className="block">
          <span className="text-sm font-medium text-foreground">Tên hiển thị <span className="text-muted-foreground">(tùy chọn)</span></span>
          <Input
            name="display_name"
            autoComplete="nickname"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="mt-1.5 h-11"
          />
        </label>
        <label className="block">
          <span className="text-sm font-medium text-foreground">Mật khẩu</span>
          <Input
            type="password"
            name="password"
            autoComplete="new-password"
            autoCapitalize="none"
            spellCheck={false}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1.5 h-11"
            required
          />
        </label>
        {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={loading || !username.trim() || !password} className="h-11 w-full">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Đăng ký"}
        </Button>
      </form>
    </AuthShell>
  )
}
