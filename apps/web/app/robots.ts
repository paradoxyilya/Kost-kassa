import type { MetadataRoute } from "next";

// кабинет и админку в индекс не пускаем: там всё за входом, робот только жрёт краулинг-бюджет
const base = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ?? "https://kassa-kz.site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/terms", "/privacy", "/design"],
        disallow: ["/api/", "/admin", "/dashboard", "/pos", "/sales", "/stock", "/money", "/orders", "/purchasing", "/reports", "/settings", "/staff", "/documents", "/customers", "/start", "/welcome", "/dev/"],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
