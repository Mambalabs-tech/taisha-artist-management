"use client"

import { useCallback, useState } from "react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"
import { X, ArrowRight, Bot, Sparkles, Loader2 } from "lucide-react"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  AutomationBuilder,
  type BuilderInitial,
} from "@/components/automations/automation-builder"
import { cn } from "@/lib/utils"
import { ScrollArea } from "@/components/ui/scroll-area"

interface AIAutomationAssistantProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onGenerate: (initial: BuilderInitial) => void
}

export function AIAutomationAssistant({
  open,
  onOpenChange,
  onGenerate,
}: AIAutomationAssistantProps) {
  const t = useTranslations("Automations.builder.aiAssistant")
  const [description, setDescription] = useState("")
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleGenerate = useCallback(async () => {
    if (!description.trim()) return
    setGenerating(true)
    setError(null)
    try {
      const res = await fetch("/api/ai/automation-generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ description }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(
          body?.error ??
            body?.code ??
            t("generateFailed", { defaultValue: "Failed to generate automation" }),
        )
        return
      }
      onGenerate({
        name: body.name || t("untitled", { defaultValue: "Untitled automation" }),
        description: body.description || "",
        trigger_type: body.trigger_type,
        trigger_config: body.trigger_config || {},
        is_active: false,
        steps: (body.steps || []).map((s: any) => ({
          cid: `c_ai_${Math.random().toString(36).slice(2)}`,
          id: undefined,
          step_type: s.step_type,
          step_config: s.step_config || {},
          branches: s.branches
            ? {
                yes: (s.branches.yes || []).map((child: any) => ({
                  cid: `c_ai_${Math.random().toString(36).slice(2)}`,
                  id: undefined,
                  step_type: child.step_type,
                  step_config: child.step_config || {},
                })),
                no: (s.branches.no || []).map((child: any) => ({
                  cid: `c_ai_${Math.random().toString(36).slice(2)}`,
                  id: undefined,
                  step_type: child.step_type,
                  step_config: child.step_config || {},
                })),
              }
            : undefined,
        })),
      })
      onOpenChange(false)
      setDescription("")
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t("generateFailed"),
      )
    } finally {
      setGenerating(false)
    }
  }, [description, onGenerate, onOpenChange, t])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bot className="h-5 w-5" />
            {t("title")}
          </DialogTitle>
          <DialogDescription>
            {t("subtitle")}
          </DialogDescription>
        </DialogHeader>
        <div className="px-4 py-3 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              {t("describeLabel")}
            </label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("placeholder")}
              className="min-h-[200px] bg-muted text-foreground"
              rows={6}
            />
            <p className="mt-1 text-[11px] text-muted-foreground">
              {t("describeHint")}
            </p>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-700 text-sm">
              {error}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button
            type="button"
            onClick={handleGenerate}
            disabled={generating || !description.trim()}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {generating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <Sparkles className="h-4 w-4 mr-2" />
                {t("generate")}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}