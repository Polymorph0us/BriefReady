import type { Metadata } from 'next';
import { Inter, Playfair_Display } from 'next/font/google';
import { QueryProvider } from '@/components/QueryProvider';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const playfair = Playfair_Display({
  subsets: ['latin'],
  variable: '--font-playfair',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'BriefReady — Zero Silent Assumptions',
  description:
    'Turn vague client requests into verified, quote-linked project briefs and ready-to-send client questionnaires.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${playfair.variable}`}>
      <body className="font-sans antialiased selection:bg-emerald-200 selection:text-emerald-950">
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
}
