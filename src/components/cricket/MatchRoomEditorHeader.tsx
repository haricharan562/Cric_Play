import { ArrowLeft } from "lucide-react";

export function EditorHeader({
  title,
  onBack,
  label = "Back",
}: {
  title: string;
  onBack: () => void;
  label?: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-secondary text-foreground hover:bg-muted"
        aria-label={label}
      >
        <ArrowLeft className="h-5 w-5" />
      </button>
      <h1 className="font-display text-2xl font-bold text-foreground">{title}</h1>
    </div>
  );
}
