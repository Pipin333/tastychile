import React from "react";
import Link from "next/link";
import Image from "next/image";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import BellaDurmienteBackground from "@/components/BellaDurmienteBackground";
import { getPublicProductOffering } from "@/lib/services/public-catalog";
import { formatCLP } from "@/lib/money";

export const dynamic = "force-dynamic";

const WHATSAPP_NUMBER =
  process.env.NEXT_PUBLIC_WHATSAPP_NUMBER?.replace(/\D/g, "") || "56997997447";
const WHATSAPP_URL = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
  "Hola Selva Alta Roasters, quiero consultar por el café de especialidad Marsellesa 250g."
)}`;

export default async function Home() {
  const product = await getPublicProductOffering();

  const commitments = [
    {
      tag: "Equidad de Género y Comunidad",
      title: "Liderazgo y equidad en la cosecha",
      description:
        "Trabajamos mano a mano con la cooperativa agrícola en La Bella Durmiente, impulsando activamente la equidad de género y la autonomía económica de las mujeres caficultoras y recolectoras, con primas justas por sobre el mercado.",
    },
    {
      tag: "Biodiversidad y Suelo",
      title: "Cultivo bajo sombra agroforestal",
      description:
        "Nuestros cafetos crecen integrados con el bosque nativo a 1.820 msnm. La sombra natural y la neblina constante protegen los ecosistemas de la selva nubosa y permiten una maduración lenta que concentra azúcares sin pesticidas químicos.",
    },
    {
      tag: "Logística y Huella",
      title: "Tueste local y despacho consciente",
      description:
        "Cuidamos cada lote en pequeños envíos hacia Chile para asegurar frescura y calidad consistente. En Santiago coordinamos entregas con rutas optimizadas para que el café llegue a tu mesa en su mejor punto.",
    },
  ];

  const originGallery = [
    {
      src: "/images/origen/plantacion-selva-alta.png",
      alt: "Cafetales bajo sombra en la selva nubosa de Tingo María",
      stage: "01 · La Montaña y el Bosque",
      title: "Cultivo bajo sombra a 1.820 metros",
      description:
        "Nuestros cafetos crecen rodeados de neblina y árboles nativos frente a La Bella Durmiente en Tingo María, Huánuco, Perú.",
    },
    {
      src: "/images/origen/cerezas-marsellesa.png",
      alt: "Cerezas rojas maduras de café variedad Marsellesa en la rama",
      stage: "02 · Cosecha en Cereza Roja",
      title: "Recolección manual selectiva",
      description:
        "Solo cosechamos cerezas variedad Marsellesa en su punto exacto de madurez, logrando un dulzor natural que alcanza 87 puntos SCA.",
    },
    {
      src: "/images/origen/grano-verde-tostado.png",
      alt: "Granos de café verde junto a granos recién tostados",
      stage: "03 · Del Grano Verde al Tueste",
      title: "Café tostado en grano de 250g",
      description:
        "Envasado en bolsas selladas de 250 gramos con válvula desgasificadora para preservar intactos su aroma y dulzor.",
    },
  ];

  return (
    <div className="min-h-screen bg-[#FAF6F0] text-[#2A1B12] flex flex-col font-sans selection:bg-[#9E2A2B] selection:text-white">
      <BellaDurmienteBackground variant="home" />
      <Navbar />

      <main className="relative z-10 flex-grow pt-36 pb-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Hero Section: Logo Selva Alta + Café de especialidad peruano + Foto real + CTA WhatsApp */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center pb-20 sm:pb-24">
            <div className="lg:col-span-7 bg-[#FAF6F0]/88 backdrop-blur-md rounded-2xl p-6 sm:p-8 border border-[#DFD3C3]/80 shadow-sm">
              <div className="flex items-center gap-3 mb-5">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 64 64"
                  fill="none"
                  className="w-10 h-10 flex-shrink-0"
                  aria-hidden="true"
                >
                  <rect width="64" height="64" rx="14" fill="#143326" />
                  <circle cx="46" cy="18" r="7" fill="#9E2A2B" />
                  <circle cx="44" cy="16" r="2" fill="#FAF6F0" fillOpacity="0.45" />
                  <path
                    d="M8 46 L16 38 L22 40 L28 31 L34 35 L42 24 L56 38 L56 52 C56 54.2 54.2 56 52 56 L12 56 C9.8 56 8 54.2 8 52 Z"
                    fill="#2D6A4F"
                  />
                  <path
                    d="M8 46 L16 38 L22 40 L28 31 L34 35 L42 24 L56 38"
                    stroke="#FAF6F0"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <div>
                  <span className="font-mono text-[11px] uppercase tracking-widest text-[#9E2A2B] font-semibold block">
                    Selva Alta Roasters
                  </span>
                  <span className="font-mono text-xs text-[#1E4D38] font-medium">
                    Café de especialidad peruano · Tingo María, Huánuco
                  </span>
                </div>
              </div>

              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-[#143326] leading-[1.12] mb-5">
                Café de especialidad peruano de origen amazónico, en tu taza.
              </h1>

              <p className="text-base sm:text-lg text-[#4A3F35] leading-relaxed mb-8">
                Traemos a Chile nuestro lote familiar{" "}
                <strong className="text-[#2A1B12]">
                  Marsellesa de Altura ({product.scaScore.toFixed(1)} puntos SCA)
                </strong>
                , cultivado a {product.altitudeMasl.toLocaleString("es-CL")} msnm
                en las laderas verdes de La Bella Durmiente. Dulce, achocolatado
                y sin amargor, en bolsas selladas de {product.unitWeightGrams} g.
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <a
                  href={WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center bg-[#9E2A2B] hover:bg-[#7D2021] text-white font-semibold text-sm px-6 py-3.5 rounded-lg shadow-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#143326]"
                >
                  Pedir por WhatsApp (+569 97997447)
                </a>
                <Link
                  href="/club"
                  className="inline-flex items-center justify-center bg-[#FFFDF9] hover:bg-[#F3ECE1] text-[#143326] border border-[#DFD3C3] font-semibold text-sm px-6 py-3.5 rounded-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9E2A2B]"
                >
                  Encargar online (250g)
                </Link>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="relative rounded-2xl overflow-hidden border border-[#DFD3C3] bg-[#F3ECE1] shadow-md">
                <Image
                  src={product.imageUrl}
                  alt="Bolsa sellada de 250g de café Selva Alta Roasters junto a preparación"
                  width={800}
                  height={600}
                  priority
                  className="w-full aspect-[4/3] object-cover"
                />
                <div className="p-4 bg-[#FFFDF9]/95 border-t border-[#DFD3C3] flex items-center justify-between text-xs gap-3">
                  <div>
                    <span className="font-bold text-[#143326] block">
                      Marsellesa · {product.unitWeightGrams}g en grano
                    </span>
                    <span className="text-[#6E5D4F]">
                      {product.originRegion}, {product.originCountry}
                    </span>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <span className="font-mono font-bold text-[#9E2A2B] text-base block">
                      {formatCLP(product.effectivePriceClp)}
                    </span>
                    {product.isPromoEffective && (
                      <span className="font-mono text-[11px] text-[#6E5D4F] line-through block">
                        {formatCLP(product.regularPriceClp)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Producto: Fotografía real + Peso + Precio vigente centralizado + Disponibilidad real */}
          <section id="producto" className="mb-20">
            <div className="bg-[#FFFDF9]/95 backdrop-blur-md border border-[#DFD3C3] rounded-2xl overflow-hidden shadow-sm grid grid-cols-1 md:grid-cols-12">
              <div className="md:col-span-5 bg-[#F3ECE1] border-b md:border-b-0 md:border-r border-[#DFD3C3]">
                <Image
                  src={product.imageUrl}
                  alt="Envase sellado de 250 gramos Selva Alta Roasters"
                  width={720}
                  height={600}
                  className="w-full h-full min-h-[260px] object-cover"
                />
              </div>
              <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs uppercase tracking-widest text-[#1E4D38] font-semibold">
                      Producto Destacado · Precio Único Oficial
                    </span>
                    <span
                      data-testid="public-availability-badge"
                      className={`font-mono text-[11px] font-semibold px-2.5 py-1 rounded-full border ${
                        product.availabilityStatus === "OUT_OF_STOCK"
                          ? "bg-[#9E2A2B]/10 text-[#9E2A2B] border-[#9E2A2B]/30"
                          : "bg-[#1E4D38]/10 text-[#143326] border-[#1E4D38]/25"
                      }`}
                    >
                      {product.availabilityLabel}
                    </span>
                  </div>

                  <div>
                    <h2 className="text-2xl sm:text-3xl font-bold text-[#143326]">
                      {product.name}
                    </h2>
                    <p className="text-sm text-[#4A3F35] mt-2 leading-relaxed">
                      Café tostado en grano de especialidad, variedad{" "}
                      <strong>{product.variety}</strong>, cultivado en{" "}
                      <strong>
                        {product.originRegion}, {product.originCountry}
                      </strong>{" "}
                      a {product.altitudeMasl.toLocaleString("es-CL")} msnm con{" "}
                      <strong>{product.scaScore.toFixed(0)} puntos SCA</strong>.
                      Presentación en bolsa sellada de{" "}
                      <strong>{product.unitWeightGrams} gramos</strong> con
                      válvula desgasificadora.
                    </p>
                  </div>

                  {/* Centralized live pricing display */}
                  <div className="bg-[#FAF6F0] border border-[#DFD3C3] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <span className="font-mono text-[11px] uppercase tracking-wider text-[#6E5D4F] block">
                        {product.isPromoEffective
                          ? "Precio Promocional Vigente · 250g (IVA incluido)"
                          : "Precio Vigente · 250g (IVA incluido)"}
                      </span>
                      <div className="flex items-baseline gap-3 mt-1">
                        <span
                          data-testid="public-effective-price"
                          className="font-mono text-3xl font-bold text-[#143326]"
                        >
                          {formatCLP(product.effectivePriceClp)}
                        </span>
                        {product.isPromoEffective && (
                          <span
                            data-testid="public-regular-price"
                            className="font-mono text-base text-[#6E5D4F] line-through"
                          >
                            {formatCLP(product.regularPriceClp)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-right">
                      <span className="font-mono text-xs text-[#2A1B12] font-semibold block">
                        Grano entero · 250 g
                      </span>
                      {product.isPromoEffective && product.savingsClp > 0 && (
                        <span className="inline-block mt-1 font-mono text-[11px] font-bold bg-[#9E2A2B] text-white px-2.5 py-0.5 rounded">
                          Ahorras {formatCLP(product.savingsClp)} (-{product.discountPercent}%)
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Volume Tiers synced from centralized pricing policy */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    <Link
                      href="/club"
                      className="bg-[#FAF6F0] hover:bg-[#F3ECE1] border border-[#DFD3C3] rounded-xl p-3 transition-colors"
                    >
                      <span className="font-mono text-[10px] uppercase text-[#6E5D4F] block">
                        1 Bolsa · 250g
                      </span>
                      <span className="font-mono text-base font-bold text-[#143326] block mt-0.5">
                        {formatCLP(product.effectivePriceClp)}
                      </span>
                      <span className="text-[11px] text-[#6E5D4F] block">
                        Grano entero sellado
                      </span>
                    </Link>

                    <Link
                      href="/club"
                      className="bg-[#FAF6F0] hover:bg-[#F3ECE1] border border-[#1E4D38]/35 rounded-xl p-3 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[10px] uppercase text-[#1E4D38] font-semibold">
                          Pack 1 Kilo (4×250g)
                        </span>
                        {product.pack1kgDiscountPercent > 0 && (
                          <span className="font-mono text-[9px] font-bold bg-[#9E2A2B] text-white px-1.5 py-0.5 rounded">
                            -{product.pack1kgDiscountPercent}%
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 mt-0.5">
                        <span
                          data-testid="public-pack-1kg-price"
                          className="font-mono text-base font-bold text-[#143326]"
                        >
                          {formatCLP(product.pack1kgPriceClp)}
                        </span>
                        {product.pack1kgRegularPriceClp > product.pack1kgPriceClp && (
                          <span className="font-mono text-[10px] text-[#6E5D4F] line-through">
                            {formatCLP(product.pack1kgRegularPriceClp)}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-[#1E4D38] font-medium block mt-0.5">
                        Envío gratis en Santiago
                      </span>
                    </Link>

                    <Link
                      href="/club"
                      className="bg-[#FAF6F0] hover:bg-[#F3ECE1] border border-[#9E2A2B]/35 rounded-xl p-3 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[10px] uppercase text-[#9E2A2B] font-semibold">
                          Caja 3 Kilos (12×250g)
                        </span>
                        {product.pack3kgDiscountPercent > 0 && (
                          <span className="font-mono text-[9px] font-bold bg-[#9E2A2B] text-white px-1.5 py-0.5 rounded shrink-0">
                            -{product.pack3kgDiscountPercent}%
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 mt-0.5">
                        <span
                          data-testid="public-pack-3kg-price"
                          className="font-mono text-base font-bold text-[#143326]"
                        >
                          {formatCLP(product.pack3kgPriceClp)}
                        </span>
                        {product.pack3kgRegularPriceClp > product.pack3kgPriceClp && (
                          <span className="font-mono text-[10px] text-[#6E5D4F] line-through">
                            {formatCLP(product.pack3kgRegularPriceClp)}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-[#1E4D38] font-medium block mt-0.5">
                        Mejor precio · Envío gratis
                      </span>
                    </Link>
                  </div>
                  <p className="text-[11px] text-[#6E5D4F]">
                    Actualmente despachamos en <strong>grano entero</strong> con válvula desgasificadora (moliendas a medida disponibles próximamente).
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <a
                    href={WHATSAPP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`flex-1 inline-flex items-center justify-center font-semibold text-sm px-5 py-3 rounded-lg transition-colors ${
                      product.isAvailable
                        ? "bg-[#9E2A2B] hover:bg-[#7D2021] text-white"
                        : "bg-[#DFD3C3] text-[#4A3F35]"
                    }`}
                  >
                    {product.isAvailable
                      ? "Comprar por WhatsApp"
                      : "Consultar próxima disponibilidad"}
                  </a>
                  <Link
                    href="/club"
                    className="flex-1 inline-flex items-center justify-center bg-[#143326] hover:bg-[#1E4D38] text-[#FAF6F0] font-semibold text-sm px-5 py-3 rounded-lg transition-colors"
                  >
                    Configurar pedido online
                  </Link>
                </div>
              </div>
            </div>
          </section>

          {/* Nuestro Café: Visual Origin Journey */}
          <section id="nuestro-cafe" className="mb-20">
            <div className="mb-8">
              <p className="font-mono text-xs uppercase tracking-widest text-[#1E4D38] mb-1">
                Nuestro Café · De la Selva Nubosa a tu Taza
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#143326]">
                Tingo María, Perú · Variedad Marsellesa · 87 Puntos SCA
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-10">
              {originGallery.map((item) => (
                <article
                  key={item.title}
                  className="bg-[#FFFDF9]/90 backdrop-blur-md border border-[#DFD3C3] rounded-2xl overflow-hidden shadow-sm flex flex-col"
                >
                  <div className="bg-[#F3ECE1] border-b border-[#DFD3C3] overflow-hidden">
                    <Image
                      src={item.src}
                      alt={item.alt}
                      width={640}
                      height={420}
                      className="w-full aspect-[16/10] object-cover hover:scale-105 transition-transform duration-300"
                    />
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between">
                    <div>
                      <span className="font-mono text-[11px] uppercase tracking-wider text-[#9E2A2B] font-semibold block mb-1">
                        {item.stage}
                      </span>
                      <h3 className="text-lg font-bold text-[#143326] mb-2">
                        {item.title}
                      </h3>
                      <p className="text-sm text-[#4A3F35] leading-relaxed">
                        {item.description}
                      </p>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            {/* Technical Origin Grid */}
            <div className="bg-[#FFFDF9]/95 backdrop-blur-md border border-[#DFD3C3] rounded-2xl p-6 sm:p-10 shadow-sm">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-10">
                <div className="bg-[#F3ECE1] border border-[#DFD3C3] rounded-xl p-3.5">
                  <span className="block text-[11px] text-[#6E5D4F] mb-1">Origen</span>
                  <span className="text-xs font-bold text-[#143326]">
                    Tingo María, Perú
                  </span>
                </div>
                <div className="bg-[#F3ECE1] border border-[#DFD3C3] rounded-xl p-3.5">
                  <span className="block text-[11px] text-[#6E5D4F] mb-1">Variedad</span>
                  <span className="text-xs font-bold text-[#2A1B12]">Marsellesa</span>
                </div>
                <div className="bg-[#F3ECE1] border border-[#DFD3C3] rounded-xl p-3.5">
                  <span className="block text-[11px] text-[#6E5D4F] mb-1">Altitud</span>
                  <span className="font-mono text-xs font-bold text-[#143326]">
                    1.820 msnm
                  </span>
                </div>
                <div className="bg-[#F3ECE1] border border-[#DFD3C3] rounded-xl p-3.5">
                  <span className="block text-[11px] text-[#6E5D4F] mb-1">Puntaje</span>
                  <span className="font-mono text-xs font-bold text-[#9E2A2B]">
                    87 puntos SCA
                  </span>
                </div>
                <div className="bg-[#F3ECE1] border border-[#DFD3C3] rounded-xl p-3.5">
                  <span className="block text-[11px] text-[#6E5D4F] mb-1">Formato</span>
                  <span className="text-xs font-bold text-[#2A1B12]">
                    Tostado en grano
                  </span>
                </div>
                <div className="bg-[#F3ECE1] border border-[#DFD3C3] rounded-xl p-3.5">
                  <span className="block text-[11px] text-[#6E5D4F] mb-1">Presentación</span>
                  <span className="font-mono text-xs font-bold text-[#143326]">
                    Bolsa 250 g
                  </span>
                </div>
              </div>

              {/* Nuestra Historia: Emprendimiento familiar chileno */}
              <div id="nuestra-historia" className="border-t border-[#DFD3C3] pt-8 mb-8">
                <span className="font-mono text-xs uppercase tracking-widest text-[#9E2A2B] font-semibold block mb-1">
                  Nuestra Historia
                </span>
                <h3 className="text-xl sm:text-2xl font-bold text-[#143326] mb-3">
                  Un emprendimiento familiar chileno para acercar el café de especialidad
                </h3>
                <p className="text-sm sm:text-base text-[#4A3F35] leading-relaxed max-w-3xl">
                  Selva Alta Roasters nace como un emprendimiento familiar en Chile
                  con un propósito claro: acercar el café de especialidad peruano a
                  nuevos consumidores sin tecnicismos innecesarios ni barreras.
                  Seleccionamos directamente café Marsellesa de altura cultivado en
                  Tingo María, Huánuco, cuidando cada paso para ofrecer un perfil
                  dulce, equilibrado y honesto tanto para hogares como para
                  cafeterías y empresas.
                </p>
              </div>

              {/* 3 Pilares */}
              <div className="border-t border-[#DFD3C3] pt-8">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  {commitments.map((item) => (
                    <div
                      key={item.title}
                      className="bg-[#FAF6F0] border border-[#DFD3C3] rounded-xl p-5 flex flex-col justify-between"
                    >
                      <div>
                        <span className="font-mono text-[10px] uppercase tracking-wider text-[#9E2A2B] font-bold block mb-2">
                          {item.tag}
                        </span>
                        <h4 className="text-base font-bold text-[#143326] mb-2">
                          {item.title}
                        </h4>
                        <p className="text-xs sm:text-sm text-[#4A3F35] leading-relaxed">
                          {item.description}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Contacto Directo: WhatsApp +569 97997447 + selvaalta.cl + B2B */}
          <section id="contacto" className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-[#FFFDF9]/90 backdrop-blur-md border border-[#DFD3C3] rounded-2xl p-6 sm:p-8 flex flex-col justify-between shadow-sm">
              <div>
                <p className="font-mono text-xs uppercase tracking-widest text-[#9E2A2B] font-semibold mb-2">
                  Contacto Directo · Venta al Detalle
                </p>
                <h3 className="text-xl font-bold text-[#143326] mb-3">
                  Escríbenos por WhatsApp o encarga en línea
                </h3>
                <p className="text-sm text-[#4A3F35] leading-relaxed mb-4">
                  Atención directa de la familia Selva Alta para resolver dudas,
                  coordinar entregas en Santiago y asesorarte en tu preparación.
                </p>
                <ul className="space-y-1.5 font-mono text-xs text-[#143326] mb-6">
                  <li>
                    WhatsApp:{" "}
                    <a
                      href={WHATSAPP_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold text-[#9E2A2B] hover:underline"
                    >
                      +569 97997447
                    </a>
                  </li>
                  <li>
                    Sitio web: <span className="font-semibold">selvaalta.cl</span>
                  </li>
                  <li>
                    Correo:{" "}
                    <a
                      href="mailto:comercial@selvaalta.cl"
                      className="underline hover:text-[#9E2A2B]"
                    >
                      comercial@selvaalta.cl
                    </a>
                  </li>
                </ul>
              </div>
              <a
                href={WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center w-full bg-[#9E2A2B] hover:bg-[#7D2021] text-white font-semibold text-sm px-5 py-3.5 rounded-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#143326]"
              >
                Hablar por WhatsApp (+569 97997447)
              </a>
            </div>

            <div className="bg-[#143326] text-[#FAF6F0] border border-[#1E4D38] rounded-2xl p-6 sm:p-8 flex flex-col justify-between shadow-sm">
              <div>
                <p className="font-mono text-xs uppercase tracking-widest text-[#A9BFA8] font-semibold mb-2">
                  Cafeterías · Restaurantes · Hoteles · Oficinas
                </p>
                <h3 className="text-xl font-bold text-[#FAF6F0] mb-3">
                  Café de especialidad para tu barra o equipo
                </h3>
                <p className="text-sm text-[#D5CBB8] leading-relaxed mb-6">
                  Abastecemos barras de especialidad, restaurantes y oficinas en
                  Santiago en bolsas selladas de 250g que conservan el aroma y
                  coordinamos muestras comerciales para degustación.
                </p>
              </div>
              <Link
                href="/b2b"
                className="inline-flex items-center justify-center w-full bg-[#FAF6F0] hover:bg-[#EFE4D2] text-[#143326] font-semibold text-sm px-5 py-3.5 rounded-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                Solicitar muestra o cotización B2B
              </Link>
            </div>
          </section>
        </div>
      </main>

      <Footer />
    </div>
  );
}
