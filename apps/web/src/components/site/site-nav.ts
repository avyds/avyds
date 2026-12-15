export interface SiteNavLink {
  href: string;
  label: string;
}

export const siteNavLinks: SiteNavLink[] = [
  { href: "/", label: "خانه" },
  { href: "/features", label: "قابلیت‌ها" },
  { href: "/pricing", label: "قیمت‌گذاری" },
  { href: "/blog", label: "بلاگ" },
  { href: "/about", label: "درباره ما" },
];
