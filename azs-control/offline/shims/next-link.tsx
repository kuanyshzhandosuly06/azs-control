import type { AnchorHTMLAttributes, ReactNode } from 'react'

// next/link орнына: hash-маршрутизация (#/debts)
export default function Link({ href, children, ...rest }: { href: string; children?: ReactNode } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a href={'#' + href} {...rest}>{children}</a>
}
