import './globals.css';

export const metadata = {
  title: process.env.SHOP_NAME || 'SHOP',
  description: process.env.SHOP_INTRO || 'Seeds with Stories',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
