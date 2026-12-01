import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Tin đã lưu",
}

/**
 * Passes the page through; exists so the client page below it can have its own document title.
 * @param props.children - the page element.
 * @returns the children unchanged.
 */
export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
