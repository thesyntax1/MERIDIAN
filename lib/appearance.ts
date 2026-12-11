export const appearanceKey = "meridian.appearance.v1";
export const themes = ["light", "dark", "system"] as const;
export const densities = ["comfortable", "compact"] as const;
export type Appearance = { theme: typeof themes[number]; density: typeof densities[number]; collapsed: boolean };
export const defaultAppearance: Appearance = { theme: "light", density: "comfortable", collapsed: false };

export function readAppearance(raw: string | null): Appearance {
  try {
    const value = JSON.parse(raw ?? "null");
    if (!value || typeof value !== "object" || Array.isArray(value)) return defaultAppearance;
    return {
      theme: themes.includes(value.theme) ? value.theme : defaultAppearance.theme,
      density: densities.includes(value.density) ? value.density : defaultAppearance.density,
      collapsed: value.collapsed === true,
    };
  } catch { return defaultAppearance; }
}

export const prefersDark = "(prefers-color-scheme: dark)";
export const darkThemeColor = "#101a16";
export const lightThemeColor = "#f4f6f2";
export function resolveTheme(preference: Appearance["theme"], systemDark: boolean) {
  return preference === "dark" || (preference === "system" && systemDark) ? "dark" : "light";
}

// A fixed bootstrap (no user-provided values in the script) sets the palette and rail before first paint.
export const appearanceBootstrap = `(()=>{try{const p=JSON.parse(localStorage.getItem(${JSON.stringify(appearanceKey)}));if(!p||typeof p!=='object'||Array.isArray(p))return;const d=document.documentElement.dataset;d.theme=p.theme==='dark'||(p.theme==='system'&&matchMedia(${JSON.stringify(prefersDark)}).matches)?'dark':'light';if(p.density==='compact')d.density='compact';if(p.collapsed===true)d.rail='collapsed';}catch{}})();`;
