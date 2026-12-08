"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Download, Eye, LoaderCircle, MapPin, Pencil, Search, X } from "lucide-react";
import SignaturePad from "@/app/signature-pad";
import type { SignaturePoint, WorkOrderStatus, WorkOrderView } from "@/lib/work-orders";
import { WORK_ORDER_CALENDAR_DURATION_MINUTES } from "@/lib/calendar";
import { isWarrantyMonths, WARRANTY_MONTH_OPTIONS, type WarrantyMonths } from "@/lib/work-order-warranty";

type ManagedUser = { idusuario: string; usuario: string; perfil: string };
type WorkOrderForm = {
  tareas: string;
  direccion: string;
  fecha_programada: string;
  hora_programada: string;
  usuario_asignado: string;
  estado: WorkOrderStatus;
};
const workOrderQuantityFormatter = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 4 });
type SignatureFlow = {
  workOrder: WorkOrderView;
  adminForm: WorkOrderForm | null;
  step: 1 | 2;
  clientStrokes?: SignaturePoint[][];
  responsibleStrokes?: SignaturePoint[][];
  warrantyMonths?: WarrantyMonths | "";
};

function getStockSourceLabel(workOrder: WorkOrderView, material: WorkOrderView["materiales"][number]) {
  const quantityFromStock = material.cantidad_desde_stock;
  if (quantityFromStock === undefined) return "Origen de stock no registrado";
  if (quantityFromStock <= 0) {
    return workOrder.uso_stock_confirmado ? "Sin unidades disponibles al aprobar" : "No se usó stock";
  }
  if (quantityFromStock >= material.cantidad) return "Proviene totalmente de stock";
  const missing = material.cantidad - quantityFromStock;
  return `Stock parcial: ${workOrderQuantityFormatter.format(quantityFromStock)} de ${workOrderQuantityFormatter.format(material.cantidad)} (faltan ${workOrderQuantityFormatter.format(missing)})`;
}

const statusLabels: Record<WorkOrderStatus, string> = {
  pendiente: "Pendiente",
  programada: "Programada",
  en_curso: "En curso",
  completada: "Completada",
  cancelada: "Cancelada",
};
const statusChoices: Record<WorkOrderStatus, WorkOrderStatus[]> = {
  pendiente: ["pendiente", "programada", "en_curso"],
  programada: ["programada", "en_curso"],
  en_curso: ["en_curso", "completada"],
  completada: ["completada"],
  cancelada: ["cancelada"],
};

export default function WorkOrdersAdmin({ isAdmin }: { isAdmin: boolean }) {
  const [workOrders, setWorkOrders] = useState<WorkOrderView[]>([]);
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<WorkOrderView | null>(null);
  const [viewingItems, setViewingItems] = useState<WorkOrderView | null>(null);
  const [form, setForm] = useState<WorkOrderForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [signatureFlow, setSignatureFlow] = useState<SignatureFlow | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadData() {
    setLoading(true);
    setError("");
    try {
      const responses = await Promise.all([
        fetch("/api/work-orders"),
        ...(isAdmin ? [fetch("/api/users")] : []),
      ]);
      const results = await Promise.all(responses.map((response) => response.json()));
      const failedIndex = responses.findIndex((response) => !response.ok);
      if (failedIndex >= 0) throw new Error(results[failedIndex].message ?? "No se pudieron cargar las órdenes.");
      setWorkOrders(results[0].items);
      if (isAdmin) setUsers(results[1].items.filter((user: ManagedUser) => user.perfil !== "Admin"));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "No se pudieron cargar las órdenes.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const responses = await Promise.all([
          fetch("/api/work-orders"),
          ...(isAdmin ? [fetch("/api/users")] : []),
        ]);
        const results = await Promise.all(responses.map((response) => response.json()));
        const failedIndex = responses.findIndex((response) => !response.ok);
        if (failedIndex >= 0) throw new Error(results[failedIndex].message ?? "No se pudieron cargar las órdenes.");
        if (!active) return;
        setWorkOrders(results[0].items);
        if (isAdmin) setUsers(results[1].items.filter((user: ManagedUser) => user.perfil !== "Admin"));
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "No se pudieron cargar las órdenes.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void initialize();
    return () => { active = false; };
  }, [isAdmin]);

  function editWorkOrder(workOrder: WorkOrderView) {
    setSelected(workOrder);
    setForm({
      tareas: workOrder.tareas,
      direccion: workOrder.direccion,
      fecha_programada: workOrder.fecha_programada,
      hora_programada: workOrder.hora_programada ?? "",
      usuario_asignado: workOrder.usuario_asignado,
      estado: workOrder.estado,
    });
    setError("");
  }

  async function updateStatus(workOrder: WorkOrderView, estado: WorkOrderStatus) {
    if (estado === "completada" && workOrder.estado !== "completada") {
      setError("");
      setNotice("");
      setSignatureFlow({ workOrder, adminForm: null, step: 1, warrantyMonths: "" });
      return;
    }
    setUpdatingId(workOrder.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/work-orders/${workOrder.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estado }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "No se pudo actualizar la orden.");
      setWorkOrders((items) => items.map((item) => item.id === workOrder.id ? { ...item, estado } : item));
      setNotice("Estado de la orden actualizado.");
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "No se pudo actualizar la orden.");
    } finally {
      setUpdatingId(null);
    }
  }

  async function saveWorkOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !form) return;
    if (form.estado === "completada" && selected.estado !== "completada") {
      setError("");
      setNotice("");
      setSignatureFlow({ workOrder: selected, adminForm: form, step: 1, warrantyMonths: "" });
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/work-orders/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "No se pudo guardar la orden.");
      await loadData();
      setSelected(null);
      setForm(null);
      setNotice("Orden de trabajo actualizada.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "No se pudo guardar la orden.");
    } finally {
      setSaving(false);
    }
  }

  async function acceptSignature(strokes: SignaturePoint[][]) {
    if (!signatureFlow) return;
    if (signatureFlow.step === 1) {
      setSignatureFlow({ ...signatureFlow, clientStrokes: strokes, step: 2 });
      return;
    }
    if (!signatureFlow.clientStrokes) {
      setError("Volvé a registrar la firma del cliente antes de continuar.");
      setSignatureFlow({ ...signatureFlow, step: 1 });
      return;
    }

    setError("");
    setSignatureFlow({ ...signatureFlow, responsibleStrokes: strokes, warrantyMonths: "" });
  }

  async function completeWorkOrder() {
    if (!signatureFlow) return;
    const flow = signatureFlow;
    if (!flow.clientStrokes || !flow.responsibleStrokes) {
      setError("Volvé a registrar ambas firmas antes de continuar.");
      return;
    }
    if (!isWarrantyMonths(flow.warrantyMonths)) {
      setError("Seleccioná un plazo de garantía de 3, 6 o 12 meses.");
      return;
    }

    setSaving(Boolean(flow.adminForm));
    setUpdatingId(flow.adminForm ? null : flow.workOrder.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/work-orders/${encodeURIComponent(flow.workOrder.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(flow.adminForm ?? {}),
          estado: "completada",
          signatures: {
            client: { strokes: flow.clientStrokes },
            responsible: { strokes: flow.responsibleStrokes },
          },
          meses_garantia: flow.warrantyMonths,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "No se pudo completar la orden.");
      setWorkOrders((items) => items.map((item) => item.id === flow.workOrder.id ? { ...item, ...result.workOrder } : item));
      if (flow.adminForm) {
        setSelected(null);
        setForm(null);
      }
      setSignatureFlow(null);
      setNotice("Orden completada y firmas guardadas.");
    } catch (signatureError) {
      setError(signatureError instanceof Error ? signatureError.message : "No se pudo completar la orden.");
    } finally {
      setSaving(false);
      setUpdatingId(null);
    }
  }

  async function downloadInvoice(workOrder: WorkOrderView) {
    setDownloadingId(workOrder.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/work-orders/${encodeURIComponent(workOrder.id)}/export`);
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.message ?? "No se pudo descargar la factura.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `factura-orden-${workOrder.id}.pdf`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("Factura descargada.");
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "No se pudo descargar la factura.");
    } finally {
      setDownloadingId(null);
    }
  }

  const visibleOrders = workOrders.filter((workOrder) => {
    const searchable = `${workOrder.descripcion} ${workOrder.cliente?.nombre ?? ""} ${workOrder.cliente?.apellido ?? ""} ${workOrder.direccion}`.toLocaleLowerCase();
    return searchable.includes(query.trim().toLocaleLowerCase());
  });

  return (
    <section className="users-admin work-orders-admin">
      <header className="users-admin-heading">
        <div><span className="eyebrow">GESTIÓN DE SERVICIOS</span><h1>Órdenes de trabajo</h1><p>Coordiná tareas, materiales, fechas y técnicos asignados.</p></div>
      </header>
      {notice && <p className="users-message users-message-success" role="status">{notice}</p>}
      {error && !selected && !signatureFlow && <p className="users-message users-message-error" role="alert">{error}</p>}
      <div className="users-table-toolbar">
        <label className="users-search"><Search size={16} /><input onChange={(event) => setQuery(event.target.value)} placeholder="Buscar orden, cliente o dirección" value={query} /></label>
        <span>{workOrders.length} {workOrders.length === 1 ? "orden" : "órdenes"}</span>
      </div>
      <div aria-busy={loading} className="work-order-cards">
        {loading
          ? <p className="work-order-cards-message" role="status"><LoaderCircle className="loading-spinner" size={17} /> Cargando órdenes...</p>
          : visibleOrders.length ? visibleOrders.map((workOrder) => {
            const assignee = users.find((user) => user.idusuario === workOrder.usuario_asignado);
            const lineCount = workOrder.materiales.length + (workOrder.servicios?.length ?? 0);
            return <article className="work-order-card" key={workOrder.id}>
              <header className="work-order-card-heading">
                <div>
                  <span className="eyebrow">ORDEN DE TRABAJO</span>
                  <h2>{workOrder.descripcion}</h2>
                  <small>{lineCount} {lineCount === 1 ? "renglón" : "renglones"} del presupuesto</small>
                </div>
                <span className={`budget-status work-order-status-${workOrder.estado}`}>{statusLabels[workOrder.estado]}</span>
              </header>
              <div className="work-order-card-client">
                <strong>{workOrder.cliente ? `${workOrder.cliente.nombre} ${workOrder.cliente.apellido}` : "Cliente no disponible"}</strong>
                {workOrder.cliente?.telefono && <span>{workOrder.cliente.telefono}</span>}
              </div>
              <dl className="work-order-card-details">
                <div><dt>Programación</dt><dd>{workOrder.fecha_programada || "Sin programar"}</dd></div>
                <div><dt>Técnico</dt><dd>{assignee?.usuario ?? (workOrder.usuario_asignado ? "Técnico asignado" : "Sin asignar")}</dd></div>
                <div className="work-order-card-address"><dt>Dirección del trabajo</dt><dd>{workOrder.direccion || "Dirección pendiente"}</dd></div>
              </dl>
              {lineCount > 0
                ? <div className="work-order-card-lines">
                  <button
                    aria-label={`Ver productos y servicios de ${workOrder.descripcion}`}
                    className="work-order-view-items"
                    onClick={() => setViewingItems(workOrder)}
                    type="button"
                  >
                    <Eye aria-hidden="true" size={15} />
                    Ver productos y servicios
                    <span>{lineCount}</span>
                  </button>
                </div>
                : <p className="work-order-card-no-lines">Esta orden no tiene productos ni servicios asociados.</p>}
              <footer className="work-order-card-actions">
                {workOrder.estado === "completada" && <button
                  aria-label={`Descargar factura de ${workOrder.descripcion}`}
                  className="users-cancel-button work-order-invoice-action"
                  disabled={downloadingId === workOrder.id}
                  onClick={() => void downloadInvoice(workOrder)}
                  title="Descargar factura PDF"
                  type="button"
                >
                  {downloadingId === workOrder.id ? <LoaderCircle aria-hidden="true" className="loading-spinner" size={15} /> : <Download size={15} />}
                  {downloadingId === workOrder.id ? "Descargando..." : "Factura PDF"}
                </button>}
                {workOrder.direccion.trim()
                  ? <a
                    aria-label={`Abrir mapa de ${workOrder.direccion}`}
                    className="users-icon-button work-order-map-action"
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(workOrder.direccion)}`}
                    rel="noopener noreferrer"
                    target="_blank"
                    title="Abrir dirección en Google Maps"
                  ><MapPin size={16} /><span>Ver mapa</span></a>
                  : <button aria-label="La orden no tiene dirección" className="users-icon-button work-order-map-action" disabled title="No hay una dirección cargada" type="button"><MapPin size={16} /><span>Sin dirección</span></button>}
                <label className="work-order-card-status">
                  <span>Actualizar estado</span>
                  <select aria-label={`Actualizar estado de ${workOrder.descripcion}`} className="work-order-status-select" disabled={updatingId === workOrder.id} onChange={(event) => void updateStatus(workOrder, event.target.value as WorkOrderStatus)} value={workOrder.estado}>
                    {statusChoices[workOrder.estado].map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}
                  </select>
                </label>
                {isAdmin && <button aria-label={`Editar orden ${workOrder.descripcion}`} className="users-cancel-button" onClick={() => editWorkOrder(workOrder)} title="Editar orden" type="button"><Pencil size={15} /> Editar orden</button>}
              </footer>
            </article>;
          }) : <p className="work-order-cards-message">{query ? "No hay órdenes que coincidan con la búsqueda." : isAdmin ? "Todavía no hay órdenes. Se crean al aceptar un presupuesto." : "No tenés órdenes asignadas."}</p>}
      </div>
      {selected && form && <div className="users-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) { setSelected(null); setForm(null); } }}>
        <section aria-labelledby="work-order-title" aria-modal="true" className="users-modal work-order-modal" role="dialog">
          <header className={`users-modal-heading modal-heading-${error ? "error" : "info"}`}><div><span className="eyebrow">ORDEN DE TRABAJO</span><h2 id="work-order-title">{selected.descripcion}</h2><p>{selected.cliente ? `${selected.cliente.nombre} ${selected.cliente.apellido} · ${selected.cliente.telefono}` : "Cliente no disponible"}</p></div><button aria-label="Cerrar" className="users-icon-button" disabled={saving} onClick={() => { setSelected(null); setForm(null); }} type="button"><X size={18} /></button></header>
          <form className="work-order-editor" onSubmit={saveWorkOrder}>
            <div className="work-order-editor-fields">
              <label className="budget-field">Fecha programada<input
                onChange={(event) => {
                  const fechaProgramada = event.target.value;
                  setForm({ ...form, fecha_programada: fechaProgramada, hora_programada: fechaProgramada ? form.hora_programada : "" });
                }}
                type="date"
                value={form.fecha_programada}
              /></label>
              <label className="budget-field">Hora programada ({WORK_ORDER_CALENDAR_DURATION_MINUTES} minutos)<input
                onChange={(event) => setForm({ ...form, hora_programada: event.target.value })}
                required={Boolean(form.fecha_programada)}
                type="time"
                value={form.hora_programada}
              /></label>
              <label className="budget-field">Estado<select onChange={(event) => setForm({ ...form, estado: event.target.value as WorkOrderStatus })} value={form.estado}>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              <label className="budget-field work-order-field-wide">Dirección del trabajo<input maxLength={240} onChange={(event) => setForm({ ...form, direccion: event.target.value })} value={form.direccion} /></label>
              <label className="budget-field work-order-field-wide">Tareas<input maxLength={2000} onChange={(event) => setForm({ ...form, tareas: event.target.value })} required value={form.tareas} /></label>
              <label className="budget-field work-order-field-wide">Técnico asignado<select onChange={(event) => setForm({ ...form, usuario_asignado: event.target.value })} value={form.usuario_asignado}><option value="">Sin asignar</option>{users.map((user) => <option key={user.idusuario} value={user.idusuario}>{user.usuario}</option>)}</select></label>
            </div>
            <section className="work-order-materials"><h3>Productos del presupuesto</h3>{selected.materiales.length ? selected.materiales.map((material, index) => <div key={`${material.idproducto}-${index}`}><span><span>{material.descripcion_producto}</span><small>{getStockSourceLabel(selected, material)}</small></span><strong>{material.cantidad}</strong></div>) : <p>No hay productos asociados.</p>}</section>
            {(selected.servicios?.length ?? 0) > 0 && <section className="work-order-materials"><h3>Servicios del presupuesto</h3>{selected.servicios?.map((service, index) => <div key={`${service.idservicio}-${index}`}><span>{service.descripcion_servicio} ({service.unidad_servicio})</span><strong>{service.cantidad}</strong></div>)}</section>}
            {error && <p className="users-message users-message-error" role="alert">{error}</p>}
            <div className="user-editor-actions"><button className="users-cancel-button" disabled={saving} onClick={() => { setSelected(null); setForm(null); }} type="button">Cancelar</button><button className="users-save-button" disabled={saving} type="submit">{saving && <LoaderCircle className="loading-spinner" size={14} />}{saving ? "Guardando..." : "Guardar orden"}</button></div>
          </form>
        </section>
      </div>}
      {viewingItems && <div className="users-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setViewingItems(null); }}>
        <section aria-labelledby="work-order-items-title" aria-modal="true" className="users-modal work-order-modal" role="dialog">
          <header className="users-modal-heading modal-heading-info">
            <div>
              <span className="eyebrow">ORDEN DE TRABAJO</span>
              <h2 id="work-order-items-title">Productos y servicios</h2>
              <p>{viewingItems.descripcion}{viewingItems.cliente ? ` · ${viewingItems.cliente.nombre} ${viewingItems.cliente.apellido}` : ""}</p>
            </div>
            <button aria-label="Cerrar" className="users-icon-button" onClick={() => setViewingItems(null)} type="button"><X size={18} /></button>
          </header>
          <div className="work-order-editor work-order-items-view">
            {viewingItems.materiales.length > 0 && <section className="work-order-materials">
              <h3>Productos y origen</h3>
              {viewingItems.materiales.map((material, index) => <div key={`${material.idproducto}-${index}`}>
                <span><span>{material.descripcion_producto}</span><small>{getStockSourceLabel(viewingItems, material)}</small></span>
                <strong>{material.cantidad}</strong>
              </div>)}
            </section>}
            {(viewingItems.servicios?.length ?? 0) > 0 && <section className="work-order-materials">
              <h3>Servicios del presupuesto</h3>
              {viewingItems.servicios?.map((service, index) => <div key={`${service.idservicio}-${index}`}>
                <span>{service.descripcion_servicio} ({service.unidad_servicio})</span>
                <strong>{service.cantidad}</strong>
              </div>)}
            </section>}
            <div className="user-editor-actions">
              <button className="users-cancel-button" onClick={() => setViewingItems(null)} type="button">Cerrar</button>
            </div>
          </div>
        </section>
      </div>}
      {signatureFlow && !signatureFlow.responsibleStrokes && <SignaturePad
        key={`${signatureFlow.workOrder.id}-${signatureFlow.step}`}
        description={error || (signatureFlow.step === 1
          ? "Para completar la orden, primero registrá la firma de conformidad del cliente."
          : "Firma del cliente aceptada. Ahora registrá la firma del responsable del trabajo.")}
        initialStrokes={signatureFlow.step === 1 ? signatureFlow.clientStrokes ?? [] : []}
        onAccept={(strokes) => void acceptSignature(strokes)}
        onBack={signatureFlow.step === 2 ? () => { setError(""); setSignatureFlow({ ...signatureFlow, step: 1 }); } : undefined}
        onCancel={() => { if (!saving && !updatingId) { setSignatureFlow(null); setError(""); } }}
        saving={saving || Boolean(updatingId)}
        signerName={signatureFlow.step === 1
          ? signatureFlow.workOrder.cliente
            ? `${signatureFlow.workOrder.cliente.nombre} ${signatureFlow.workOrder.cliente.apellido}`
            : "Cliente"
          : "Responsable técnico"}
        step={signatureFlow.step}
        title={signatureFlow.step === 1 ? "Firma del cliente" : "Firma del responsable"}
      />}
      {signatureFlow?.responsibleStrokes && <div className="users-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving && !updatingId) { setSignatureFlow(null); setError(""); } }}>
        <section aria-labelledby="work-order-warranty-title" aria-modal="true" className="users-modal work-order-modal" role="dialog">
          <header className={`users-modal-heading modal-heading-${error ? "error" : "info"}`}>
            <div><span className="eyebrow">ORDEN DE TRABAJO</span><h2 id="work-order-warranty-title">Seleccionar garantía</h2><p>{signatureFlow.workOrder.descripcion}</p></div>
            <button aria-label="Cerrar" className="users-icon-button" disabled={saving || Boolean(updatingId)} onClick={() => { setSignatureFlow(null); setError(""); }} type="button"><X size={18} /></button>
          </header>
          <form className="work-order-editor" onSubmit={(event) => { event.preventDefault(); void completeWorkOrder(); }}>
            <label className="budget-field">Duración de la garantía
              <select
                onChange={(event) => {
                  const months = Number(event.target.value);
                  setSignatureFlow({ ...signatureFlow, warrantyMonths: isWarrantyMonths(months) ? months : "" });
                }}
                required
                value={signatureFlow.warrantyMonths ?? ""}
              >
                <option value="">Seleccioná la cantidad de meses</option>
                {WARRANTY_MONTH_OPTIONS.map((months) => <option key={months} value={months}>{months} meses</option>)}
              </select>
            </label>
            {error && <p className="users-message users-message-error" role="alert">{error}</p>}
            <div className="user-editor-actions">
              <button className="users-cancel-button" disabled={saving || Boolean(updatingId)} onClick={() => { setError(""); setSignatureFlow({ ...signatureFlow, responsibleStrokes: undefined, warrantyMonths: "" }); }} type="button">Volver a la firma</button>
              <button className="users-save-button" disabled={saving || Boolean(updatingId) || !isWarrantyMonths(signatureFlow.warrantyMonths)} type="submit">
                {(saving || Boolean(updatingId)) && <LoaderCircle className="loading-spinner" size={14} />}
                {saving || updatingId ? "Guardando..." : "Completar orden"}
              </button>
            </div>
          </form>
        </section>
      </div>}
    </section>
  );
}
