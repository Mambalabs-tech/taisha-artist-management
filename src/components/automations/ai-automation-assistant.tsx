"use client"

import { useCallback, useState } from "react"
import { useTranslations } from "next-intl"
import { toast } from "sonner"
import { Bot, Sparkles, Loader2, Pencil } from "lucide-react"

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
import type { BuilderInitial } from "@/components/automations/automation-builder"
import { cn } from "@/lib/utils"

type Mode = "create" | "edit"

interface AIAutomationAssistantProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onGenerate: (initial: BuilderInitial) => void
  mode?: Mode
  currentAutomation?: BuilderInitial
  /** Translation namespace prefix — defaults to Automations.builder for
   *  automations, Flows.builder for flows. Keys are looked up under
   *  <namespace>.aiAssistant.* */
  tNamespace?: "Automations.builder" | "Flows.builder"
}

export function AIAutomationAssistant({
  open,
  onOpenChange,
  onGenerate,
  mode = "create",
  currentAutomation,
  tNamespace = "Automations.builder",
}: AIAutomationAssistantProps) {
  const t = useTranslations(tNamespace)
  const [description, setDescription] = useState("")
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const isEdit = mode === "edit"

  const handleGenerate = useCallback(async () => {
    if (!description.trim()) return
    setGenerating(true)
    setError(null)
    try {
      const endpoint = isEdit ? "/api/ai/automation-edit" : "/api/ai/automation-generate"
      const body: Record<string, unknown> = { description }
      if (isEdit && currentAutomation) {
        body.currentAutomation = {
          name: currentAutomation.name,
          description: currentAutomation.description,
          trigger_type: currentAutomation.trigger_type,
          trigger_config: currentAutomation.trigger_config,
          steps: currentAutomation.steps.map((s) => ({
            step_type: s.step_type,
            step_config: s.step_config,
            branches: s.branches,
          })),
        }
      }

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(
          data?.error ??
            data?.code ??
            t("editFailed", { defaultValue: "Failed to edit automation" }),
        )
        return
      }
      onGenerate({
        name: data.name || t("untitled", { defaultValue: "Untitled automation" }),
        description: data.description || "",
        trigger_type: data.trigger_type,
        trigger_config: data.trigger_config || {},
        is_active: false,
        steps: (data.steps || []).map((s: any) => ({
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
        err instanceof Error
          ? err.message
          : t(isEdit ? "editFailed" : "generateFailed", {
              defaultValue: isEdit ? "Failed to edit automation" : "Failed to generate automation",
            }),
      )
    } finally {
      setGenerating(false)
    }
  }, [description, isEdit, currentAutomation, onGenerate, onOpenChange, t])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isEdit ? <Pencil className="h-5 w-5" /> : <Bot className="h-5 w-5" />}
            {isEdit ? t("editTitle") : t("title")}
          </DialogTitle>
          <DialogDescription>
            {isEdit ? t("editSubtitle") : t("subtitle")}
          </DialogDescription>
        </DialogHeader>
        <div className="px-4 py-3 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              {isEdit ? t("editDescribeLabel") : t("describeLabel")}
            </label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={isEdit ? t("editPlaceholder") : t("placeholder")}
              className="min-h-[200px] bg-muted text-foreground"
              rows={6}
            />
            <p className="mt-1 text-[11px] text-muted-foreground">
              {isEdit ? t("editDescribeHint") : t("describeHint")}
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
                {isEdit ? t("edit") : t("generate")}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
