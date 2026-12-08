/**
 * Picture files are stored on Lovable's file host. The school's own domain is
 * hosted elsewhere and cannot serve those paths, so always point pictures at
 * the Lovable address — it works on every domain the site is served from.
 */
const ASSET_ORIGIN = "https://thevapreneursschool.lovable.app";

export function assetUrl(asset: { url: string }): string {
  return asset.url.startsWith("/__l5e/") ? `${ASSET_ORIGIN}${asset.url}` : asset.url;
}
