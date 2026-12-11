"use client";

import { useEffect, useRef, useState } from "react";
import { Check, LayoutList, ListCollapse, Monitor, Moon, Sun, SunMoon } from "lucide-react";
import { appearanceKey, darkThemeColor, defaultAppearance, lightThemeColor, prefersDark, readAppearance, resolveTheme, type Appearance } from "@/lib/appearance";
import { Popover } from "./ui";

function paint(appearance: Appearance) {
  const theme = resolveTheme(appearance.theme, window.matchMedia(prefersDark).matches);
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.density = appearance.density;
  root.dataset.rail = appearance.collapsed ? "collapsed" : "expanded";
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? darkThemeColor : lightThemeColor);
}

export function useAppearance() {
  const [appearance, setAppearance] = useState(defaultAppearance);
  const current = useRef<Appearance>(defaultAppearance);
  useEffect(() => {
    try { current.current = readAppearance(localStorage.getItem(appearanceKey)); } catch { /* Optional device preference. */ }
    const restore = () => { setAppearance(current.current); paint(current.current); };
    restore();
    function sync(event: StorageEvent) {
      if (event.storageArea !== localStorage || (event.key !== null && event.key !== appearanceKey)) return;
      current.current = readAppearance(event.newValue);
      restore();
    }
    const media = window.matchMedia(prefersDark);
    const updateSystem = () => { if (current.current.theme === "system") paint(current.current); };
    media.addEventListener("change", updateSystem);
    window.addEventListener("storage", sync);
    return () => { media.removeEventListener("change", updateSystem); window.removeEventListener("storage", sync); };
  }, []);
  function update(patch: Partial<Appearance>) {
    const next = { ...current.current, ...patch };
    current.current = next;
    paint(next);
    setAppearance(next);
    try { localStorage.setItem(appearanceKey, JSON.stringify(next)); } catch { /* Keep this tab usable. */ }
  }
  return { appearance, update };
}

const palettes = [
  { value: "light", label: "Açık", icon: Sun },
  { value: "dark", label: "Koyu", icon: Moon },
  { value: "system", label: "Sistem", icon: Monitor },
] as const;
const spacing = [
  { value: "comfortable", label: "Rahat", icon: LayoutList },
  { value: "compact", label: "Kompakt", icon: ListCollapse },
] as const;

export function AppearanceMenu({ appearance, update }: ReturnType<typeof useAppearance>) {
  return <Popover className="icon-button appearance-trigger" label="Görünüm ayarları" trigger={<SunMoon size={19} strokeWidth={1.75} />}>
    {() => <div className="appearance-menu">
      <div className="appearance-head"><strong>Görünüm</strong><small>Tercihler yalnız bu tarayıcıda saklanır.</small></div>
      <div className="appearance-label">Renk teması</div>
      <div className="appearance-options" role="group" aria-label="Renk teması">{palettes.map(({ value, label, icon: Icon }) => <button key={value} type="button" aria-pressed={appearance.theme === value} onClick={() => update({ theme: value })}><Icon size={17} />{label}{appearance.theme === value && <Check size={12} className="appearance-check" />}</button>)}</div>
      <div className="appearance-label">Liste aralığı</div>
      <div className="appearance-options appearance-density" role="group" aria-label="Liste aralığı">{spacing.map(({ value, label, icon: Icon }) => <button key={value} type="button" aria-pressed={appearance.density === value} onClick={() => update({ density: value })}><Icon size={17} />{label}{appearance.density === value && <Check size={12} className="appearance-check" />}</button>)}</div>
    </div>}
  </Popover>;
}
