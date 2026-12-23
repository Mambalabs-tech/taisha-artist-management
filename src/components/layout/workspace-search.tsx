"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { LoaderCircle, Search, UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { contactSearchFilter } from "@/lib/contacts/search-filter";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

interface SearchContact {
  id: string;
  name: string | null;
  phone: string;
  email: string | null;
  company: string | null;
}

type SearchStatus = "idle" | "loading" | "ready" | "error";

export function WorkspaceSearch() {
  const t = useTranslations("WorkspaceSearch");
  const router = useRouter();
  const requestId = useRef(0);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchContact[]>([]);
  const [status, setStatus] = useState<SearchStatus>("idle");
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(true);
      }
    }

    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(() => {
    const term = query.trim();
    if (!open || term.length < 2) return;

    const currentRequestId = ++requestId.current;
    const timer = window.setTimeout(async () => {
      const filter = contactSearchFilter(term, { includeEmail: true });
      if (!filter) {
        setResults([]);
        setStatus("ready");
        return;
      }

      setStatus("loading");
      try {
        const { data, error } = await createClient()
          .from("contacts")
          .select("id, name, phone, email, company")
          .or(filter)
          .order("created_at", { ascending: false })
          .limit(8);

        if (currentRequestId !== requestId.current) return;
        if (error) throw error;

        setResults(data ?? []);
        setStatus("ready");
      } catch (error) {
        if (currentRequestId !== requestId.current) return;
        console.error("[workspace-search] contact search failed:", error);
        setResults([]);
        setStatus("error");
      }
    }, 200);

    return () => {
      window.clearTimeout(timer);
      requestId.current += 1;
    };
  }, [open, query, retryToken]);

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (!nextOpen) {
      setQuery("");
      setResults([]);
      setStatus("idle");
    }
  }

  function openContact(contactId: string) {
    handleOpenChange(false);
    router.push(`/contacts?contact=${encodeURIComponent(contactId)}`);
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={t("openSearch")}
        onClick={() => setOpen(true)}
        className="gap-2 text-muted-foreground"
      >
        <Search aria-hidden className="size-4" />
        <span className="hidden sm:inline">{t("openSearch")}</span>
        <kbd className="hidden rounded border border-border px-1.5 py-0.5 text-[10px] font-medium sm:inline">
          ⌘K
        </kbd>
      </Button>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="border-border bg-popover sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-popover-foreground">
              {t("title")}
            </DialogTitle>
            <DialogDescription>{t("description")}</DialogDescription>
          </DialogHeader>

          <div className="relative">
            <Search
              aria-hidden
              className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              autoFocus
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setResults([]);
                setStatus("idle");
              }}
              placeholder={t("placeholder")}
              aria-label={t("placeholder")}
              className="border-border bg-background pl-9"
            />
          </div>

          <div className="max-h-[50vh] min-h-28 overflow-y-auto">
            {query.trim().length < 2 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {t("minimum")}
              </p>
            ) : status === "loading" ? (
              <div className="flex justify-center py-8">
                <LoaderCircle
                  aria-label={t("loading")}
                  className="size-5 animate-spin text-primary"
                />
              </div>
            ) : status === "error" ? (
              <div role="alert" className="py-6 text-center">
                <p className="text-sm text-destructive">{t("error")}</p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setRetryToken((value) => value + 1)}
                  className="mt-2"
                >
                  {t("retry")}
                </Button>
              </div>
            ) : status === "ready" && results.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {t("noResults")}
              </p>
            ) : results.length > 0 ? (
              <ul className="space-y-1">
                {results.map((contact) => {
                  const name = contact.name || contact.email || contact.phone;
                  return (
                    <li key={contact.id}>
                      <button
                        type="button"
                        onClick={() => openContact(contact.id)}
                        className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                          <UserRound aria-hidden className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-foreground">
                            {name || t("unnamedContact")}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {[contact.company, contact.phone, contact.email]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
