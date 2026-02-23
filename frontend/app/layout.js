import "./globals.css";

export const metadata = {
  title: "Visualise My Python",
  description: "Step through Python execution with frames and heap references",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
