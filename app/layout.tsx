import { RootProvider } from 'fumadocs-ui/provider/next';
import './global.css';
import type { Metadata } from 'next';
import { docsSiteUrl } from '@/lib/shared';

export const metadata: Metadata = {
  metadataBase: new URL(docsSiteUrl),
  title: {
    default: 'OtterDesk user guide',
    template: '%s | OtterDesk docs',
  },
  description: 'Install OtterDesk, connect computers, and learn to hire and supervise co-workers with step-by-step guides and desktop screenshots.',
};

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="flex flex-col min-h-screen">
        <RootProvider>{children}</RootProvider>
      </body>
    </html>
  );
}
