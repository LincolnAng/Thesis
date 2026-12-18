"use client";

import { TransactionTypesCard } from "@/components/settings/transaction-types-card";
import { AiProviderCard } from "@/components/settings/ai-provider-card";
import { AiLimitCard } from "@/components/settings/ai-limit-card";
import { AiCostsPanel } from "@/components/settings/ai-costs-panel";
import { isExecutive, useCurrentUser } from "@/lib/auth/current-user";
import { useEffect, useState, type ChangeEvent } from "react";
import { useTheme } from "next-themes";
import { Database, Download, Languages, Moon, Sheet, Type, Upload } from "lucide-react";
import { TEXT_SIZE_LABELS, useTextSize } from "@/lib/summary/text-size";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Segmented } from "@/components/ui/kit";
import { getSnapshot, restoreLocalCollections } from "@/lib/store/store";
import type { BotLanguage } from "@/lib/sheets/settings";
import { YourNameCard } from "@/components/settings/owner-name-card";
import { ActivityCard, PeopleCard } from "@/components/settings/people-card";
import { SpreadsheetButton } from "@/components/settings/spreadsheet-button";
import { UnitsCard } from "@/components/settings/units-card";
import { cn } from "@/lib/utils";
import { Page, PageTabs } from "@/components/layout/page";

const LANGUAGE_LABELS: Record<BotLanguage, string> = {
  english: "English",
  filipino: "Filipino (Tagalog)",
  cebuano: "Cebuano (Bisaya)",
};

interface SettingsState {
  hasKey: boolean;
  keyPreview: string | null;
  model: string | null;
  botLanguage: BotLanguage;
  spreadsheetUrl: string | null;
}

export default function SettingsPageInner() {
  const exec = isExecutive(useCurrentUser());
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [settings, setSettings] = useState<SettingsState | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [languageSaving, setLanguageSaving] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [tab, setTab] = useState<"general" | "people" | "types" | "activity" | "ai" | "costs" | "sheet">("general");
  // A link straight to a tab, e.g. ?tab=types from the transaction form.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "types") setTab("types");
  }, []);
  const [textSize, setTextSize] = useTextSize();

  // next-themes resolves the real theme synchronously on the client's first render
  // (to avoid a flash), which is already ahead of what the server rendered — so
  // "theme !== undefined" alone isn't hydration-safe. Gating on a mount flag that
  // only flips true in an effect (i.e. strictly after hydration) is the documented
  // fix for this exact library.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/settings")
      .then((res) => res.json())
      .then((json) => {
        if (cancelled) return;
        if (!json.success) {
          setLoadError(true);
          return;
        }
        setSettings({
          hasKey: json.hasKey,
          keyPreview: json.keyPreview,
          model: json.model,
          botLanguage: json.botLanguage ?? "english",
          spreadsheetUrl: json.spreadsheetUrl ?? null,
        });
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function saveLanguage(next: BotLanguage) {
    if (!settings) return;
    const previous = settings.botLanguage;
    setSettings({ ...settings, botLanguage: next }); // optimistic — feels instant, matches the dark mode toggle
    setLanguageSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ botLanguage: next }),
      });
      const json = await res.json();
      if (!json.success) setSettings((s) => (s ? { ...s, botLanguage: previous } : s));
    } catch {
      setSettings((s) => (s ? { ...s, botLanguage: previous } : s));
    } finally {
      setLanguageSaving(false);
    }
  }

  function exportBackup() {
    const snapshot = getSnapshot();
    const backup = {
      exportedAt: new Date().toISOString(),
      products: snapshot.products,
      rawMaterials: snapshot.rawMaterials,
      suppliers: snapshot.suppliers,
      categoryBudgets: snapshot.categoryBudgets,
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mang-kikos-cocoa-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function importBackup(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target?.result));
        restoreLocalCollections(parsed);
        setBackupMessage("Restored — products, stock, and suppliers are back from your backup file, and synced to Google Sheets.");
      } catch {
        setBackupMessage("Couldn't read that file — make sure it's a backup exported from this app.");
      }
    };
    reader.readAsText(file);
  }

  // An employee's Settings is their own profile: the rest — AI key, spreadsheet, backups,
  // reset — is the owners', and the server refuses those requests from an employee anyway.
  // Dark mode and text size are this device's own.
  const lookCards = (
    <>
      <Card>
        <CardContent className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-sm font-medium text-foreground">
            <Moon className="h-4 w-4" /> Dark mode
          </span>
          {mounted && <Switch checked={theme === "dark"} onCheckedChange={(checked) => setTheme(checked ? "dark" : "light")} />}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-sm font-medium text-foreground">
            <Type className="h-4 w-4" /> Text size
          </span>
          <Segmented
            label="Text size"
            value={textSize}
            onChange={setTextSize}
            options={(["small", "medium", "large"] as const).map((size) => ({
              value: size,
              label: TEXT_SIZE_LABELS[size],
              // Each option shown at its own size, so the choice previews itself.
              className: size === "small" ? "!text-[12px]" : size === "medium" ? "!text-[14px]" : "!text-[16px]",
            }))}
          />
        </CardContent>
      </Card>
    </>
  );

  if (!exec) {
    return (
      <Page title="Settings">
        <div className="flex w-full max-w-4xl flex-col gap-4">
          <YourNameCard />
          {lookCards}
          {/* The list of profiles; an employee can change only their own PIN here. */}
          <PeopleCard />
        </div>
      </Page>
    );
  }

  return (
    <Page title="Settings">
    <div className="w-full max-w-4xl">
      <p className="mb-4 text-sm text-muted-foreground">
        Your name and how the app looks, who did what, the AI assistant and what it costs, and where your data is kept.
      </p>

      <div className="mb-5">
        <PageTabs
          tabs={[
            ["general", "General"],
            ["people", "People"],
            ["types", "Transaction types"],
            ["activity", "History"],
            ["ai", "AI assistant"],
            ["costs", "AI costs"],
            ["sheet", "Google Sheet"],
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>

      {tab === "general" && (
        <div className="flex flex-col gap-4">
      <YourNameCard />

      {lookCards}

      <UnitsCard />
        </div>
      )}

      {tab === "people" && (
        <div className="flex flex-col gap-4">
          <PeopleCard />
        </div>
      )}

      {tab === "types" && <TransactionTypesCard />}

      {tab === "activity" && (
        <div className="flex flex-col gap-4">
          <ActivityCard />
        </div>
      )}

      {tab === "ai" && (
        <div className="flex flex-col gap-4">
      <Card>
        <CardContent className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="flex items-center gap-2 text-sm font-medium text-foreground">
              <Languages className="h-4 w-4" /> Bot language
            </span>
            <span className="text-xs text-muted-foreground">
              What BAi writes in: chat replies, advice, question suggestions and season notes. The app&apos;s own screens stay in English.
            </span>
          </span>
          {settings && (
            <select
              value={settings.botLanguage}
              disabled={languageSaving}
              onChange={(e) => saveLanguage(e.target.value as BotLanguage)}
              className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
            >
              {(Object.keys(LANGUAGE_LABELS) as BotLanguage[]).map((lang) => (
                <option key={lang} value={lang}>
                  {LANGUAGE_LABELS[lang]}
                </option>
              ))}
            </select>
          )}
        </CardContent>
      </Card>

      <AiProviderCard />

        </div>
      )}

      {tab === "costs" && (
        <div className="flex flex-col gap-4">
          <AiCostsPanel />
          <AiLimitCard />
        </div>
      )}

      {tab === "sheet" && (
        <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sheet className="h-4 w-4" /> Google Sheets
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Every sale, expense, product, ingredient, supplier, and budget is kept in sync with a Google
            Sheet — a readable, editable record of the whole business. Edits made directly in the sheet sync back
            here automatically within moments.
          </p>
          <div className="flex items-center gap-2 text-sm">
            <span className={cn("h-2 w-2 rounded-full", settings?.spreadsheetUrl ? "bg-success" : loadError ? "bg-danger" : "bg-faint")} />
            {settings?.spreadsheetUrl
              ? "Connected"
              : loadError
                ? "Couldn't reach Google Sheets — check the connection settings on the server"
                : settings
                  ? "Not connected — the server has no Google Sheet set up yet"
                  : "Checking…"}
          </div>
          <div className="flex flex-wrap gap-2">
            <SpreadsheetButton excel />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Database className="h-4 w-4" /> Business data backup
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Download a file with your products, recipes, stock levels, and suppliers — a manual snapshot alongside
            the automatic Google Sheets sync above. Importing a file pushes its contents back up to Sheets too.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" className="gap-1" onClick={exportBackup}>
              <Download className="h-4 w-4" /> Export backup
            </Button>
            <Button size="sm" variant="secondary" className="gap-1" asChild>
              <label className="cursor-pointer">
                <Upload className="h-4 w-4" /> Import backup
                <input type="file" accept="application/json" className="hidden" onChange={importBackup} />
              </label>
            </Button>
          </div>
          {backupMessage && <p className="text-xs text-muted-foreground">{backupMessage}</p>}
        </CardContent>
      </Card>

        </div>
      )}

    </div>
    </Page>
  );
}

