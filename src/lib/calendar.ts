export const WORK_ORDER_CALENDAR_DURATION_MINUTES = 60;

export type CalendarEntry = {
  id: string;
  fecha: string;
  hora: string;
  descripcion: string;
  duracion: number;
  usuario_creacion: string;
  origen?: "orden_trabajo";
  todo_el_dia?: boolean;
};

export type CalendarEntryInput = Omit<CalendarEntry, "id" | "usuario_creacion">;