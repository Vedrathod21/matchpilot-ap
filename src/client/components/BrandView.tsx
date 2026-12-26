import { ArrowUpRight, Check } from "lucide-react";
import { useState } from "react";
import CloudDynastyEmblem from "./CloudDynastyEmblem";

interface BrandViewProps {
  onNavigateDashboard: () => void;
  onNotify: (text: string, tone?: "ok" | "error") => void;
}

const PALETTE = [
  { name: "Infinite Black", hex: "#030509", role: "Primary Canvas & Depth" },
  { name: "Midnight Navy", hex: "#080F1D", role: "Header, Sidebar & Glass Base" },
  { name: "Cloud Silver", hex: "#D9E0E8", role: "Intelligence & Secondary Text" },
  { name: "Eternal Ivory", hex: "#F4F3EF", role: "Editorial Type & Light Realm" },
  { name: "Royal Platinum", hex: "#AAB7C8", role: "Fine Borders & Underlines" },
  { name: "Dynasty Gold", hex: "#C8A96B", role: "Prestige & Primary Authority" },
  { name: "Cosmic Blue", hex: "#315D91", role: "Infinity & Celestial Horizon" },
  { name: "Nebula Violet", hex: "#6550A0", role: "Deep Atmospheric Gradient" },
];

const PRINCIPLES = [
  {
    index: "01",
    title: "Eternal",
    text: "Timeless architectural restraint that never depends on fleeting interface trends.",
  },
  {
    index: "02",
    title: "Celestial",
    text: "Atmospheric cosmic depth anchored in Infinite Black, Cosmic Blue, and quiet platinum hairlines.",
  },
  {
    index: "03",
    title: "Sovereign",
    text: "Authoritative clarity, restrained contrast, and disciplined hierarchy built for executive finance.",
  },
  {
    index: "04",
    title: "Intelligent",
    text: "Tabular financial precision, transparent evidence trails, and zero decorative noise.",
  },
];

const PILLARS = [
  { id: "01", name: "The Entrance", subtitle: "The Dynasty Begins", desc: "Signature identity, original celestial emblem, and founding statement." },
  { id: "02", name: "The Identity", subtitle: "The DNA of a Dynasty", desc: "Eternal, Celestial, Sovereign, and Intelligent design principles." },
  { id: "03", name: "The Empire", subtitle: "The Ecosystem", desc: "MATCHPILOT AP — exception-first financial intelligence inside the Cloud Dynasty ecosystem." },
  { id: "04", name: "The Creation", subtitle: "Ideas Into Reality", desc: "Celestial Sovereignty colour architecture, gradients, and permanent CSS tokens." },
  { id: "05", name: "The Vision", subtitle: "The Light Realm", desc: "Editorial contrast dedicated to clarity, imagination, and limitless creation." },
  { id: "06", name: "The Legacy", subtitle: "Stories That Remain", desc: "Audit-ready provenance across every invoice match, vendor check, and governance record." },
  { id: "07", name: "The Connection", subtitle: "Enter the Dynasty", desc: "Monumental signature closing the platform shell across every product surface." },
];

export default function BrandView({ onNavigateDashboard, onNotify }: BrandViewProps) {
  const [copiedHex, setCopiedHex] = useState<string | null>(null);

  function copyColor(hex: string, name: string) {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(hex);
      setCopiedHex(hex);
      onNotify(`Copied ${name} (${hex}).`);
      window.setTimeout(() => setCopiedHex((curr) => (curr === hex ? null : curr)), 1800);
    } else {
      onNotify(`${name}: ${hex}`);
    }
  }

  return (
    <div className="space-y-16 pb-10 cd-reveal">
      {/* 01 · The Entrance */}
      <section className="cd-glass-card px-8 py-14 sm:px-14 sm:py-20 relative overflow-hidden">
        <div className="max-w-3xl space-y-6">
          <div className="flex items-center gap-4">
            <CloudDynastyEmblem size={48} animated />
            <div className="text-xs font-mono text-[#C8A96B]">
              01 · The Entrance
            </div>
          </div>

          <h2 className="font-display text-4xl sm:text-6xl leading-[1.08] tracking-tight text-[#F4F3EF] [text-wrap:balance]">
            We were never made to fit the sky.{" "}
            <span className="italic text-[#D9E0E8]">We were made to redefine infinity.</span>
          </h2>

          <p className="text-sm sm:text-base text-[#AAB7C8] leading-relaxed max-w-2xl">
            Cloud Dynasty establishes the permanent visual, typographic, and architectural identity governing MATCHPILOT AP and future ventures across web applications, dashboards, and digital products.
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-4 text-xs font-mono text-[#929CAB]">
            <span>Beyond Boundaries, Beyond Time</span>
            <span aria-hidden="true">·</span>
            <span>Built on Vision, United by Purpose, Defined by Infinity</span>
          </div>
        </div>
      </section>

      {/* 02 · The Identity */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#252F3D] pb-4">
          <h3 className="font-display text-3xl text-[#F4F3EF]">02. The Identity</h3>
          <span className="text-xs font-mono text-[#929CAB]">Core Design Philosophy</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {PRINCIPLES.map((p) => (
            <div key={p.index} className="cd-glass-card p-6 space-y-3">
              <p className="font-display text-3xl text-[#C8A96B]">{p.index}</p>
              <h4 className="text-base font-semibold text-[#F4F3EF]">{p.title}</h4>
              <p className="text-xs text-[#929CAB] leading-relaxed">{p.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 03 · The Seven Pillars Architecture */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#252F3D] pb-4">
          <h3 className="font-display text-3xl text-[#F4F3EF]">03. The Seven Pillars</h3>
          <span className="text-xs font-mono text-[#929CAB]">Permanent Section Architecture</span>
        </div>

        <div className="divide-y divide-[#252F3D] border-t border-b border-[#252F3D]">
          {PILLARS.map((pillar) => (
            <div
              key={pillar.id}
              className="py-4 px-2 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-4 items-baseline hover:bg-[#080F1D]/60 transition-colors"
            >
              <span className="font-mono text-xs text-[#C8A96B] md:col-span-1">{pillar.id}</span>
              <span className="font-display text-xl text-[#F4F3EF] md:col-span-3">{pillar.name}</span>
              <span className="text-xs font-mono text-[#D9E0E8] md:col-span-3">{pillar.subtitle}</span>
              <span className="text-xs text-[#929CAB] md:col-span-5">{pillar.desc}</span>
            </div>
          ))}
        </div>
      </section>

      {/* 04 · Celestial Sovereignty Palette */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#252F3D] pb-4">
          <h3 className="font-display text-3xl text-[#F4F3EF]">04. Celestial Sovereignty Palette</h3>
          <span className="text-xs font-mono text-[#929CAB]">Gold: Prestige · Silver: Intelligence · Blue: Infinity</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {PALETTE.map((swatch) => {
            const isLight = swatch.hex === "#F4F3EF" || swatch.hex === "#D9E0E8";
            return (
              <button
                key={swatch.hex}
                type="button"
                onClick={() => copyColor(swatch.hex, swatch.name)}
                className="text-left cd-glass-card overflow-hidden cursor-pointer group"
              >
                <div
                  className={`h-24 w-full flex items-end justify-end p-3 ${
                    swatch.hex === "#030509" ? "border-b border-[#252F3D]" : ""
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                >
                  <span
                    className={`font-mono text-[11px] inline-flex items-center gap-1 opacity-80 group-hover:opacity-100 ${
                      isLight ? "text-[#030509]" : "text-[#F4F3EF]"
                    }`}
                  >
                    {copiedHex === swatch.hex ? <Check className="w-3 h-3" /> : null}
                    {copiedHex === swatch.hex ? "Copied" : swatch.hex}
                  </span>
                </div>
                <div className="p-4 space-y-1">
                  <p className="text-sm font-semibold text-[#F4F3EF]">{swatch.name}</p>
                  <p className="text-xs text-[#929CAB]">{swatch.role}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 05 · The Light Realm (Signature Contrast Section) */}
      <section className="rounded-[14px] bg-[#F4F3EF] text-[#030509] px-8 py-14 sm:px-14 sm:py-20 shadow-[0_20px_60px_rgba(0,0,0,0.45)]">
        <div className="max-w-3xl space-y-6">
          <p className="text-xs font-mono text-[#315D91]">
            A Different Dimension · 05
          </p>
          <h3 className="font-display text-4xl sm:text-5xl leading-[1.1] text-[#030509] [text-wrap:balance]">
            Not everything extraordinary lives in darkness.{" "}
            <span className="italic text-[#315D91]">Some things are born in light.</span>
          </h3>
          <p className="text-sm sm:text-base text-[#252F3D] leading-relaxed max-w-2xl">
            A dedicated contrast realm symbolizing clarity, open imagination, and audit-grade financial transparency across every decision inside MATCHPILOT AP.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={onNavigateDashboard}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold border border-[#030509] bg-[#030509] text-[#F4F3EF] hover:bg-[#080F1D] transition-colors cursor-pointer"
            >
              Discover the Vision
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* 06 · Typography Voice Specimen */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="cd-glass-card p-6 space-y-2">
          <p className="text-xs font-mono text-[#C8A96B]">Primary Headings · Cormorant Garamond</p>
          <p className="font-display text-3xl text-[#F4F3EF] leading-tight">
            Where Vision <span className="italic">Becomes Legacy.</span>
          </p>
        </div>
        <div className="cd-glass-card p-6 space-y-2">
          <p className="text-xs font-mono text-[#C8A96B]">Interface & Body · Manrope</p>
          <p className="text-sm text-[#D9E0E8] leading-relaxed">
            Clean modern prose built for sustained focus across dense reconciliation queues, vendor dossiers, and approvals.
          </p>
        </div>
        <div className="cd-glass-card p-6 space-y-2">
          <p className="text-xs font-mono text-[#C8A96B]">Financial Metadata · IBM Plex Mono</p>
          <p className="font-mono-tabular text-xl text-[#F4F3EF]">USD 10,425.00</p>
          <p className="font-mono-tabular text-xs text-[#929CAB]">PO-2024-1001 · Match 100.0%</p>
        </div>
      </section>

      {/* 07 · The Connection — Monumental Brand Signature */}
      <section className="border-t border-[#252F3D] pt-12 text-center space-y-4">
        <div className="flex justify-center">
          <CloudDynastyEmblem size={40} animated />
        </div>
        <p className="font-display text-4xl sm:text-6xl tracking-[0.14em] text-[#F4F3EF]">
          CLOUD DYNASTY
        </p>
        <p className="text-xs font-mono text-[#C8A96B]">
          Beyond Boundaries. Beyond Time.
        </p>
        <p className="text-xs text-[#929CAB]">
          Infinite Possibilities, One Eternal Dynasty.
        </p>
      </section>
    </div>
  );
}
