import type { Metadata } from 'next';
import './globals.css';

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
    <html lang="en">
      <body className="font-sans antialiased selection:bg-emerald-200 selection:text-emerald-950">
        {children}
      </body>
    </html>
  );
}
