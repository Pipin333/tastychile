import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Comprar Café en Grano (250g, Pack 1 kg y Caja 3 kg)",
  description:
    "Encarga tu café de especialidad Marsellesa de Altura (87.0 SCA) de Tingo María en bolsas de 250g, Pack 1 kg o Caja 3 kg. Café tostado en grano entero con válvula (moliendas a medida próximamente).",
  alternates: {
    canonical: "/club",
  },
  openGraph: {
    title: "Comprar Café Marsellesa de Altura 250g y Packs | Selva Alta Roasters",
    description:
      "Elige tu formato (250g, 1 kilo o 3 kilos) en grano entero sellado con válvula. Despacho en bicimensajería en Santiago.",
    url: "/club",
  },
};

export default function ClubLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
