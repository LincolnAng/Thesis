"use client";

import { TransactionTypesCard } from "@/components/settings/transaction-types-card";
import { AiLimitCard } from "@/components/settings/ai-limit-card";
import { AiCostsPanel } from "@/components/settings/ai-costs-panel";
import { isExecutive, useCurrentUser } from "@/lib/auth/current-user";
import { useEffect, useState, type ChangeEvent } from "react";
import { useTheme } from "next-themes";
import { ChevronDown, ChevronUp, Database, Download, KeyRound, Languages, Moon, Sheet, Type, Upload } from "lucide-react";
import { TEXT_SIZE_LABELS, useTextSize } from "@/lib/summary/text-size";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Segmented } from "@/components/ui/kit";
import { getSnapshot, restoreLocalCollections, setApiKeyMissing } from "@/lib/store/store";
import type { BotLanguage } from "@/lib/sheets/settings";
import { YourNameCard } from "@/components/settings/owner-name-card";
import { ActivityCard, PeopleCard } from "@/components/settings/people-card";
import { SpreadsheetButton } from "@/components/settings/spreadsheet-button";
import { UnitsCard } from "@/components/settings/units-card";
import { cn } from "@/lib/utils";
import { Page, PageTabs } from "@/components/layout/page";

/** Turns Anthropic's or xAI's wording into something the owner can act on. */
function readableAiError(detail: unknown): string {
  const text = typeof detail === "string" ? detail : "";
  if (text.includes("not scoped to a workspace")) {
    return "This key belongs to the whole organization, not to a workspace. In the Anthropic Console, open a workspace and create the key there, then paste that one.";
  }
  if (text.includes("authentication_error") || text.includes("invalid x-api-key") || /incorrect api key|grok_error_40[13]/i.test(text)) {
    return "The key was rejected — check it was copied in full, and that it hasn't been revoked.";
  }
  if (/credit|billing|spending limit/i.test(text)) {
    return "The key works, but the account is out of credit.";
  }
  if (text.includes("not_found_error") || text.includes("model")) {
    return "That model name isn't available to this key. Clear the model override under Advanced.";
  }
  if (text.includes("rate_limit")) return "Too many requests just now — wait a moment and test again.";
  if (text.includes("timed out")) return "The assistant didn't answer in time. Try again.";
  return text ? `The assistant refused the request: ${text.slice(0, 160)}` : "The assistant couldn't be reached.";
}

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
  const [editingKey, setEditingKey] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [modelDraft, setModelDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [languageSaving, setLanguageSaving] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [keyTest, setKeyTest] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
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
        setModelDraft(json.model ?? "");
        setEditingKey(!json.hasKey);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function saveKey() {
    if (!keyDraft.trim()) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: keyDraft.trim() }),
      });
      const json = await res.json();
      if (!json.success) {
        setSaveMessage("Couldn't save — check your Google Sheets setup and try again.");
        return;
      }
      setApiKeyMissing(false);
      setKeyDraft("");
      setEditingKey(false);
      setSaveMessage("Saved.");
      const refreshed = await fetch("/api/settings").then((r) => r.json());
      if (refreshed.success) {
        setSettings({
          hasKey: refreshed.hasKey,
          keyPreview: refreshed.keyPreview,
          model: refreshed.model,
          botLanguage: refreshed.botLanguage ?? "english",
          spreadsheetUrl: refreshed.spreadsheetUrl ?? null,
        });
      }
    } catch {
      setSaveMessage("Couldn't reach the server — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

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

  async function saveModel() {
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: modelDraft.trim() || undefined }),
      });
      const json = await res.json();
      setSaveMessage(json.success ? "Saved." : "Couldn't save — try again.");
    } catch {
      setSaveMessage("Couldn't reach the server — check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  /**
   * Sends one real message to the assistant and reports what came back. A key can be saved,
   * look right, and still be rejected — wrong workspace, revoked, out of credit — and until
   * this existed the only symptom was the chat quietly declining to answer.
   */
  async function testKey() {
    setTesting(true);
    setKeyTest(null);
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Say OK." }),
      });
      const json = await res.json();
      if (json.success) {
        setKeyTest({ ok: true, message: "Working — the assistant answered." });
      } else if (json.reason === "missing_api_key") {
        setKeyTest({ ok: false, message: "No key is saved on the server yet." });
      } else {
        setKeyTest({ ok: false, message: readableAiError(json.detail) });
      }
    } catch {
      setKeyTest({ ok: false, message: "Couldn't reach the server to test it." });
    } finally {
      setTesting(false);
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

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-4 w-4" /> AI API key
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            This lets Mang Kiko&apos;s Cacao use AI to understand what you type and answer your questions. You&apos;ll
            need an API key: a Claude key from{" "}
            <a href="https://console.anthropic.com/" target="_blank" rel="noreferrer" className="underline decoration-dotted">
              Anthropic
            </a>{" "}
            (starts with sk-ant-) or a Grok key from{" "}
            <a href="https://console.x.ai/" target="_blank" rel="noreferrer" className="underline decoration-dotted">
              xAI
            </a>{" "}
            (starts with xai-). The key decides which AI answers.
          </p>

          {loadError && (
            <p className="text-sm text-[var(--status-warning)]">
              Couldn&apos;t load your saved settings right now. You can still try saving a new key below.
            </p>
          )}

          {!editingKey && settings?.hasKey ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-border p-2.5">
              <span className="text-sm text-foreground">
                Saved: <span className="font-mono">{settings.keyPreview}</span>
                {settings.keyPreview && <span className="ml-1.5 text-muted-foreground">· {settings.keyPreview.startsWith("xai-") ? "Grok" : "Claude"}</span>}
              </span>
              <Button size="sm" variant="secondary" onClick={() => setEditingKey(true)}>
                Change
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <Label className="text-xs">Claude or Grok API key</Label>
              <div className="flex items-center gap-2">
                <Input
                  type="password"
                  placeholder="sk-ant-... or xai-..."
                  value={keyDraft}
                  onChange={(e) => setKeyDraft(e.target.value)}
                  className="flex-1"
                />
                <Button size="sm" onClick={saveKey} disabled={saving || !keyDraft.trim()}>
                  Save
                </Button>
                {settings?.hasKey && (
                  <Button size="sm" variant="ghost" onClick={() => setEditingKey(false)}>
                    Cancel
                  </Button>
                )}
              </div>
            </div>
          )}

          {saveMessage && <p className="text-xs text-muted-foreground">{saveMessage}</p>}

          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <Button size="sm" variant="secondary" disabled={testing} onClick={() => void testKey()}>
              {testing ? "Testing…" : "Test the key"}
            </Button>
            {keyTest && (
              <span className={cn("text-xs", keyTest.ok ? "text-[var(--status-good)]" : "text-[var(--status-critical)]")}>
                {keyTest.message}
              </span>
            )}
          </div>

          <Button
            size="sm"
            variant="ghost"
            className="w-full gap-1 text-xs text-muted-foreground"
            onClick={() => setShowAdvanced((v) => !v)}
          >
            {showAdvanced ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            {showAdvanced ? "Hide advanced" : "Advanced"}
          </Button>

          {showAdvanced && (
            <div className={cn("space-y-2 border-t border-border pt-3")}>
              <Label className="text-xs">Model override</Label>
              <p className="text-xs text-muted-foreground">
                Leave blank to use the default. Only change this if you know what you&apos;re doing.
              </p>
              <div className="flex items-center gap-2">
                <Input
                  placeholder="claude-sonnet-5 or grok-4.7"
                  value={modelDraft}
                  onChange={(e) => setModelDraft(e.target.value)}
                  className="flex-1"
                />
                <Button size="sm" variant="secondary" onClick={saveModel} disabled={saving}>
                  Save
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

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

