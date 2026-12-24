import { env } from '@/config/env';

interface PageMetaProps {
  /** Page-specific title; the app name is appended. */
  title: string;
  /** 50–160 character summary for search results. */
  description: string;
}

/** Per-page <title> and meta description (React 19 hoists these into <head>). */
export function PageMeta({ title, description }: PageMetaProps) {
  return (
    <>
      <title>{`${title} | ${env.appName}`}</title>
      <meta name="description" content={description} />
    </>
  );
}
