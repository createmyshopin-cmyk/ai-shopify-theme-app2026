import type { Metadata } from 'next';

import { AppBridgeBootstrap } from './components/app-bridge-bootstrap';
import { PolarisProvider } from './components/polaris-provider';
import '@shopify/polaris/build/esm/styles.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'AI Theme Builder',
  description: 'Generate Shopify theme layouts with AI',
  other: {
    'shopify-api-key': process.env.SHOPIFY_CLIENT_ID ?? '',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const apiKey = process.env.SHOPIFY_CLIENT_ID ?? '';

  return (
    <html lang="en">
      <body>
        <AppBridgeBootstrap apiKey={apiKey} />
        <PolarisProvider>{children}</PolarisProvider>
      </body>
    </html>
  );
}
