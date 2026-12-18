import './globals.css';
import { Fraunces, Figtree } from 'next/font/google';
import Providers from './providers';
import Header from '../components/Header';
import Chatbot from '../components/Chatbot';
import MarketingConsent from '../components/MarketingConsent';

const display = Fraunces({ subsets: ['latin'], variable: '--display' });
const body = Figtree({ subsets: ['latin'], variable: '--body' });

export const metadata = { title: 'Suman Trading Company | Tiles for floors, walls and terraces', description: 'Tile showroom in Madurai. Browse sizes and prices, and ask our tile advisor in your language.' };

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body>
        <Providers>
          <Header />
          <MarketingConsent />
          <main>{children}</main>
          <footer className="foot"><div className="wrap">Suman Trading Company, Madurai, Tamil Nadu. Prices are per sq ft and may change; our team confirms every order.</div></footer>
          <Chatbot />
        </Providers>
      </body>
    </html>
  );
}
