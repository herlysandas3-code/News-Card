import React, { createContext, useContext, useEffect, useState } from "react";

export type Theme = "dark" | "light";
export type Lang = "en" | "bn";

interface Ctx {
  theme: Theme;
  setTheme: (t: Theme) => void;
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string) => string;
}

const translations: Record<Lang, Record<string, string>> = {
  en: {
    studio: "Studio", projects: "Projects", team: "Team", billing: "Billing",
    project: "Project", video: "Video", brand: "Brand", ticker: "Ticker",
    lower: "Lower 3rd", introoutro: "Intro / Outro", ad: "Ad GIF", clock: "Clock",
    export: "Export", preview: "Preview",
    save: "Save", exportVideo: "Export video",
  },
  bn: {
    studio: "স্টুডিও", projects: "প্রজেক্ট", team: "টিম", billing: "বিলিং",
    project: "প্রজেক্ট", video: "ভিডিও", brand: "ব্র্যান্ড", ticker: "টিকার",
    lower: "লোয়ার থার্ড", introoutro: "ইন্ট্রো / আউট্রো", ad: "বিজ্ঞাপন", clock: "ঘড়ি",
    export: "এক্সপোর্ট", preview: "প্রিভিউ",
    save: "সেভ", exportVideo: "ভিডিও এক্সপোর্ট",
  },
};

const UiPrefsContext = createContext<Ctx | null>(null);

export function UiPrefsProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => (localStorage.getItem("nf-theme") as Theme) || "dark");
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem("nf-lang") as Lang) || "en");

  const setTheme = (t: Theme) => {
    setThemeState(t);
    localStorage.setItem("nf-theme", t);
    document.documentElement.setAttribute("data-theme", t);
  };
  const setLang = (l: Lang) => {
    setLangState(l);
    localStorage.setItem("nf-lang", l);
  };

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const t = (key: string) => translations[lang][key] || key;

  return (
    <UiPrefsContext.Provider value={{ theme, setTheme, lang, setLang, t }}>
      {children}
    </UiPrefsContext.Provider>
  );
}

export function useUiPrefs() {
  const ctx = useContext(UiPrefsContext);
  if (!ctx) throw new Error("UiPrefsProvider missing");
  return ctx;
}