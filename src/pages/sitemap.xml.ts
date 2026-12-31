import type { APIRoute } from "astro";
import { siteConfig } from "../lib/config";
import { getProjects } from "../lib/data/projects";
import { getWriteups } from "../lib/data/writeups";

export const prerender = true;

/**
 * Sitemap dinamis (generated saat build) — endpoint preradered:
 *   - Daftar halaman statis publik (Beranda, Proyek, Sertifikat, Tentang,
 *     Kontak, Privasi, Keamanan, Write-ups, Security CV) dihitung manual
 *     dari daftar route di src/pages.
 *   - Halaman detail project dan write-up di-ambil DINAMIS dari Supabase
 *     (getProjects/getWriteups) — slug baru otomatis masuk sitemap tanpa
 *     edit manual. getWriteups hanya mengembalikan write-up yang terbit
 *     (status published), sehingga draft tidak pernah masuk.
 *   - Sertifikat TIDAK punya halaman detail — hanya halaman list-nya yang
 *     masuk (data sertifikat tidak menambah URL).
 *   - Eksklusi: /admin, /api, halaman error (404/403/429/500) — bukan
 *     halaman publik & dilarang di robots.txt.
 *   - Format multi-bahasa standar: tiap entry dilengkapi <xhtml:link
 *     rel="alternate" hreflang> untuk versi id ("id" tanpa prefix, sesuai
 *     prefixDefaultLocale: false) dan en (prefix /en/), plus x-default.
 *   - <lastmod> disertakan untuk detail project/write-up bila tanggal
 *     tersedia dari data (createdAt project; updatedAt/createdAt write-up).
 */
const site = siteConfig.url.replace(/\/+$/, "");

/** Halaman statis publik (path relatif; "" = beranda). */
const STATIC_PATHS = ["", "projects", "certificates", "about", "contact", "privacy", "security", "writeups", "security-cv"] as const;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** URL ber-trailing-slash per locale (konsisten dengan canonical di MainLayout). */
function localeUrl(locale: "id" | "en", path: string): string {
  if (path === "") return locale === "en" ? `${site}/en/` : `${site}/`;
  return locale === "en" ? `${site}/en/${path}/` : `${site}/${path}/`;
}

/** Tanggal ISO -> YYYY-MM-DD; undefined bila nilai kosong/tidak valid. */
function dateOnly(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString().slice(0, 10);
}

function entryXml(path: string, lastmod?: string): string {
  const idUrl = localeUrl("id", path);
  const enUrl = localeUrl("en", path);
  const lastmodXml = lastmod ? `\n  <lastmod>${escapeXml(lastmod)}</lastmod>` : "";
  return `<url>
  <loc>${escapeXml(idUrl)}</loc>${lastmodXml}
  <xhtml:link rel="alternate" hreflang="id" href="${escapeXml(idUrl)}" />
  <xhtml:link rel="alternate" hreflang="en" href="${escapeXml(enUrl)}" />
  <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(idUrl)}" />
</url>`;
}

export const GET: APIRoute = async () => {
  const [projects, writeups] = await Promise.all([getProjects(), getWriteups()]);

  const lastmodByPath = new Map<string, string>();
  for (const project of projects) {
    const date = dateOnly(project.createdAt);
    if (date) lastmodByPath.set(`projects/${encodeURIComponent(project.slug)}`, date);
  }
  for (const writeup of writeups) {
    const date = dateOnly(writeup.updatedAt || writeup.createdAt);
    if (date) lastmodByPath.set(`writeups/${encodeURIComponent(writeup.slug)}`, date);
  }

  const detailPaths = [
    ...projects.map((p) => `projects/${encodeURIComponent(p.slug)}`),
    ...writeups.map((w) => `writeups/${encodeURIComponent(w.slug)}`),
  ];
  const paths = Array.from(new Set<string>([...STATIC_PATHS, ...detailPaths]));

  const entries = paths.map((path) => entryXml(path, lastmodByPath.get(path)));

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries.join("\n")}
</urlset>
`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
};
