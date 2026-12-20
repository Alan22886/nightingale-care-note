import type { Metadata } from 'next';
import './nightingale.css';
import './clinical-recording.css';

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000',
  ),
  title: 'MedNote AI',
  description:
    'The three things that matter most now, with every insight traceable to its source.',
  openGraph: {
    title: 'MedNote AI',
    description: 'The three things that matter most now.',
    images: [{ url: '/mednote-og.png', width: 1200, height: 630 }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'MedNote AI',
    description: 'The three things that matter most now.',
    images: ['/mednote-og.png'],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en-US" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
