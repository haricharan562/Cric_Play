import { playerName, type InningsState, type Teams } from "@/lib/cricket/types";

export function CreaseBatterActions({
  inn,
  teams,
  editingBatter,
  onEdit,
  onRetire,
}: {
  inn: InningsState;
  teams: Teams;
  editingBatter: string | null;
  onEdit: (id: string) => void;
  onRetire: (id: string) => void;
}) {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {[inn.striker, inn.nonStriker].map((id) =>
        id ? (
          <button
            key={id}
            type="button"
            onClick={() => onEdit(id)}
            className="rounded-lg px-2 py-1 text-[11px] font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            {editingBatter === id ? "Cancel edit" : `Edit ${playerName(teams, id)}`}
          </button>
        ) : null,
      )}
      {[inn.striker, inn.nonStriker].map((id) =>
        id ? (
          <button
            key={`retire-${id}`}
            type="button"
            onClick={() => onRetire(id)}
            className="rounded-lg px-2 py-1 text-[11px] font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            Retire {playerName(teams, id)}
          </button>
        ) : null,
      )}
    </div>
  );
}
