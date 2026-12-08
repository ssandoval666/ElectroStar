"use client";

import { Download, Eye, FileDown, LoaderCircle, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { BudgetRecord, BudgetStatus, ClientRecord } from "@/lib/budgets";
import type { ServiceRecord } from "@/lib/services";

type Product = {
  idproducto: string;
  descripcion: string;
  Valor: number;
  fecha_modificacion: string;
  usuario_modificacion: string;
};

type BudgetLineInput = { idproducto: string; cantidad: number };
type BudgetServiceInput = { idservicio: string; cantidad: number };
type StockApprovalLine = {
  idproducto: string;
  descripcion: string;
  cantidad: number;
  disponible: number;
  cantidadADescontar: number;
};
type StockShortageNotice = { descripcion: string; descontada: number; faltante: number };
type ContactMode = "existing" | "new";
type BudgetForm = {
  idclientes: string;
  nombre: string;
  apellido: string;
  telefono: string;
  direccion: string;
  descripcion: string;
  fecha: string;
  estado: BudgetStatus;
  vigente_hasta: string;
  productos: BudgetLineInput[];
  servicios: BudgetServiceInput[];
};

const budgetStatusLabels: Record<BudgetStatus, string> = {
  borrador: "Borrador",
  enviado: "Enviado",
  aceptado: "Aceptado",
  rechazado: "Rechazado",
};
const emptyForm = (): BudgetForm => ({
  idclientes: "",
  nombre: "",
  apellido: "",
  telefono: "",
  direccion: "",
  descripcion: "",
  fecha: new Date().toISOString().slice(0, 10),
  estado: "borrador",
  vigente_hasta: new Date(Date.now() + 15 * 86_400_000).toISOString().slice(0, 10),
  productos: [],
  servicios: [],
});

const currencyFormatter = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" });
const dateFormatter = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const quantityFormatter = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 4 });

export default function BudgetsAdmin() {
  const [budgets, setBudgets] = useState<BudgetRecord[]>([]);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [services, setServices] = useState<ServiceRecord[]>([]);
  const [query, setQuery] = useState("");
  const [clientQuery, setClientQuery] = useState("");
  const [contactMode, setContactMode] = useState<ContactMode>("existing");
  const [form, setForm] = useState<BudgetForm>(emptyForm);
  const [editingBudget, setEditingBudget] = useState<BudgetRecord | null>(null);
  const [viewingBudget, setViewingBudget] = useState<BudgetRecord | null>(null);
  const [pendingDelete, setPendingDelete] = useState<BudgetRecord | null>(null);
  const [stockApproval, setStockApproval] = useState<StockApprovalLine[] | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const budgetViewDialog = useRef<HTMLElement | null>(null);

  async function loadData() {
    setLoading(true);
    setError("");
    try {
      const responses = await Promise.all([
        fetch("/api/budgets"),
        fetch("/api/clients"),
        fetch("/api/products"),
        fetch("/api/services"),
      ]);
      const results = await Promise.all(responses.map((response) => response.json()));
      const failedIndex = responses.findIndex((response) => !response.ok);
      if (failedIndex >= 0) throw new Error(results[failedIndex].message ?? "No se pudieron cargar los datos.");
      setBudgets(results[0].items);
      setClients(results[1].items);
      setProducts(results[2].items);
      setServices(results[3].items);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "No se pudieron cargar los datos.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/budgets"), fetch("/api/clients"), fetch("/api/products"), fetch("/api/services")])
      .then(async (responses) => {
        const results = await Promise.all(responses.map((response) => response.json()));
        const failedIndex = responses.findIndex((response) => !response.ok);
        if (failedIndex >= 0) throw new Error(results[failedIndex].message ?? "No se pudieron cargar los datos.");
        return results;
      })
      .then((results) => {
        if (!active) return;
        setBudgets(results[0].items);
        setClients(results[1].items);
        setProducts(results[2].items);
        setServices(results[3].items);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "No se pudieron cargar los datos.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!viewingBudget) return;
    budgetViewDialog.current?.focus();

    function handleViewKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setViewingBudget(null);
    }

    window.addEventListener("keydown", handleViewKeyDown);
    return () => window.removeEventListener("keydown", handleViewKeyDown);
  }, [viewingBudget]);

  function startCreate() {
    setEditingBudget(null);
    setForm({
      ...emptyForm(),
      productos: products.length ? [{ idproducto: "", cantidad: 1 }] : [],
      servicios: services.length ? [{ idservicio: "", cantidad: 1 }] : [],
    });
    setContactMode(clients.length ? "existing" : "new");
    setClientQuery("");
    setError("");
    setNotice("");
    setFormOpen(true);
  }

  function startEdit(budget: BudgetRecord) {
    const client = clients.find((item) => item.idclientes === budget.idclientes);
    setEditingBudget(budget);
    setForm({
      idclientes: budget.idclientes,
      nombre: client?.nombre ?? "",
      apellido: client?.apellido ?? "",
      telefono: client?.telefono ?? "",
      direccion: client?.direccion ?? "",
      descripcion: budget.descripcion,
      fecha: budget.fecha,
      estado: budget.estado ?? "borrador",
      vigente_hasta: budget.vigente_hasta ?? "",
      productos: budget.productos.map((item) => ({ idproducto: item.idproducto, cantidad: item.cantidad })),
      servicios: (budget.servicios ?? []).map((item) => ({ idservicio: item.idservicio, cantidad: item.cantidad })),
    });
    setContactMode("existing");
    setClientQuery("");
    setError("");
    setNotice("");
    setFormOpen(true);
  }

  function closeForm() {
    if (saving) return;
    setFormOpen(false);
    setEditingBudget(null);
    setForm(emptyForm());
  }

  function updateLine(index: number, patch: Partial<BudgetLineInput>) {
    setForm((current) => ({
      ...current,
      productos: current.productos.map((line, lineIndex) => lineIndex === index ? { ...line, ...patch } : line),
    }));
  }

  function updateServiceLine(index: number, patch: Partial<BudgetServiceInput>) {
    setForm((current) => ({
      ...current,
      servicios: current.servicios.map((line, lineIndex) => lineIndex === index ? { ...line, ...patch } : line),
    }));
  }

  async function saveBudget(useStock: boolean) {
    setSaving(true);
    setError("");
    setNotice("");
    setStockApproval(null);

    try {
      let idclientes = form.idclientes;
      if (contactMode === "new") {
        const clientResponse = await fetch("/api/clients", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nombre: form.nombre, apellido: form.apellido, telefono: form.telefono, direccion: form.direccion }),
        });
        const clientResult = await clientResponse.json();
        if (!clientResponse.ok) throw new Error(clientResult.message ?? "No se pudo guardar el cliente.");
        idclientes = (clientResult.client as ClientRecord).idclientes;
      }

      const response = await fetch(editingBudget ? `/api/budgets/${editingBudget.idpresupuesto}` : "/api/budgets", {
        method: editingBudget ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idclientes,
          descripcion: form.descripcion,
          fecha: form.fecha,
          estado: form.estado,
          vigente_hasta: form.vigente_hasta,
          productos: form.productos,
          servicios: form.servicios,
          ...(form.estado === "aceptado" && editingBudget?.estado !== "aceptado" ? { usar_stock: useStock } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "No se pudo guardar el presupuesto.");

      const approvalWarnings = Array.isArray(result.stockWarnings)
        ? result.stockWarnings as StockShortageNotice[]
        : [];
      const approvalMessage = editingBudget
        ? "Presupuesto aceptado y orden de trabajo creada."
        : "Presupuesto creado y orden de trabajo creada.";
      const stockMessage = result.stockDeducted ? " Se descontó el stock disponible." : "";
      const shortageMessage = approvalWarnings.length
        ? ` Stock insuficiente: ${approvalWarnings.map((item) => `${item.descripcion}: faltan ${quantityFormatter.format(item.faltante)} unidades; se descontaron ${quantityFormatter.format(item.descontada)}.`).join(" ")}`
        : "";
      await loadData();
      setFormOpen(false);
      setEditingBudget(null);
      setNotice(form.estado === "aceptado"
        ? `${approvalMessage}${stockMessage}${shortageMessage}`
        : editingBudget ? "Presupuesto actualizado." : "Presupuesto creado.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "No se pudo guardar el presupuesto.");
    } finally {
      setSaving(false);
    }
  }

  async function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form.productos.length && !form.servicios.length) {
      setError("Agregá al menos un producto o un servicio al presupuesto.");
      return;
    }

    const acceptingBudget = form.estado === "aceptado" && editingBudget?.estado !== "aceptado";
    if (!acceptingBudget || !form.productos.length) {
      await saveBudget(false);
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/stock");
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "No se pudo consultar el stock para aprobar el presupuesto.");
      if (!Array.isArray(result.items)) throw new Error("La respuesta del inventario no tiene un formato válido.");

      const availableByProduct = new Map<string, number>();
      for (const rawItem of result.items as unknown[]) {
        if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
          throw new Error("El inventario contiene un registro de stock inválido.");
        }
        const item = rawItem as { idproducto?: unknown; cantidad?: unknown };
        if (
          typeof item.idproducto !== "string" ||
          typeof item.cantidad !== "number" ||
          !Number.isFinite(item.cantidad) ||
          item.cantidad < 0 ||
          availableByProduct.has(item.idproducto)
        ) {
          throw new Error("El inventario contiene cantidades o productos duplicados inválidos.");
        }
        availableByProduct.set(item.idproducto, item.cantidad);
      }
      const requirements = new Map<string, { descripcion: string; cantidad: number }>();
      for (const line of form.productos) {
        const requirement = requirements.get(line.idproducto);
        if (requirement) requirement.cantidad += line.cantidad;
        else requirements.set(line.idproducto, {
          descripcion: products.find((product) => product.idproducto === line.idproducto)?.descripcion ?? line.idproducto,
          cantidad: line.cantidad,
        });
      }
      setStockApproval([...requirements.entries()].map(([idproducto, requirement]) => {
        const disponible = availableByProduct.get(idproducto) ?? 0;
        return {
          idproducto,
          descripcion: requirement.descripcion,
          cantidad: requirement.cantidad,
          disponible,
          cantidadADescontar: Math.min(disponible, requirement.cantidad),
        };
      }));
    } catch (stockError) {
      setError(stockError instanceof Error ? stockError.message : "No se pudo consultar el stock.");
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setError("");
    try {
      const response = await fetch(`/api/budgets/${pendingDelete.idpresupuesto}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? "No se pudo eliminar el presupuesto.");
      setBudgets((current) => current.filter((item) => item.idpresupuesto !== pendingDelete.idpresupuesto));
      setPendingDelete(null);
      setNotice("Presupuesto eliminado.");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "No se pudo eliminar el presupuesto.");
    } finally {
      setDeleting(false);
    }
  }

  async function exportBudget(budget: BudgetRecord) {
    setExportingId(budget.idpresupuesto);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/budgets/${budget.idpresupuesto}/export`);
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.message ?? "No se pudo exportar el presupuesto.");
      }
      const file = await response.blob();
      const fileUrl = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = fileUrl;
      link.download = `presupuesto-${budget.idpresupuesto}.pdf`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(fileUrl), 1000);
      setNotice("PDF descargado.");
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : "No se pudo exportar el presupuesto.");
    } finally {
      setExportingId(null);
    }
  }

  const visibleBudgets = budgets.filter((budget) => {
    const client = clients.find((item) => item.idclientes === budget.idclientes);
    const searchable = `${budget.descripcion} ${client?.nombre ?? ""} ${client?.apellido ?? ""}`.toLocaleLowerCase();
    return searchable.includes(query.trim().toLocaleLowerCase());
  });

  const matchingClients = useMemo(() => {
    const normalizedQuery = clientQuery.trim().toLocaleLowerCase();
    return clients.filter((client) => `${client.nombre} ${client.apellido} ${client.telefono} ${client.direccion ?? ""}`.toLocaleLowerCase().includes(normalizedQuery));
  }, [clients, clientQuery]);

  const selectedClient = clients.find((client) => client.idclientes === form.idclientes);
  const formTotal = form.productos.reduce((sum, line) => {
    const product = products.find((item) => item.idproducto === line.idproducto);
    return sum + (product ? product.Valor * (Number.isFinite(line.cantidad) ? line.cantidad : 0) : 0);
  }, 0) + form.servicios.reduce((sum, line) => {
    const service = services.find((item) => item.idservicio === line.idservicio);
    return sum + (service ? service.Valor * (Number.isFinite(line.cantidad) ? line.cantidad : 0) : 0);
  }, 0);

  return (
    <section className="users-admin budgets-admin">
      <header className="users-admin-heading">
        <div>
          <span className="eyebrow">ADMINISTRACIÓN DEL SISTEMA</span>
          <h1>Presupuestos</h1>
          <p>Prepará presupuestos con productos y servicios del catálogo.</p>
        </div>
        <button className="users-create-button" onClick={startCreate} type="button"><Plus size={16} /> Nuevo presupuesto</button>
      </header>

      {notice && <p className="users-message users-message-success" role="status">{notice}</p>}
      {error && !formOpen && !pendingDelete && <p className="users-message users-message-error" role="alert">{error}</p>}

      <div className="users-table-toolbar">
        <label className="users-search"><Search size={16} /><input onChange={(event) => setQuery(event.target.value)} placeholder="Buscar presupuesto o cliente" value={query} /></label>
        <span>{budgets.length} {budgets.length === 1 ? "presupuesto" : "presupuestos"}</span>
      </div>

      <div aria-busy={loading} className="budget-cards">
        {loading
          ? <p className="budget-cards-message" role="status"><LoaderCircle aria-hidden="true" className="loading-spinner" size={17} /> Cargando presupuestos...</p>
          : visibleBudgets.length ? visibleBudgets.map((budget) => {
            const client = clients.find((item) => item.idclientes === budget.idclientes);
            const status = budget.estado ?? "borrador";
            const isExpired = Boolean(budget.vigente_hasta && budget.vigente_hasta < new Date().toISOString().slice(0, 10) && (status === "borrador" || status === "enviado"));
            const lineCount = budget.productos.length + (budget.servicios?.length ?? 0);
            return <article className="budget-card" key={budget.idpresupuesto}>
              <header className="budget-card-heading">
                <div>
                  <span className="eyebrow">PRESUPUESTO · {dateFormatter.format(new Date(`${budget.fecha}T00:00:00Z`))}</span>
                  <h2>{budget.descripcion}</h2>
                  <small>{lineCount} {lineCount === 1 ? "renglón" : "renglones"}</small>
                </div>
                <span className={`budget-status budget-status-${isExpired ? "vencido" : status}`}>{isExpired ? "Vencido" : budgetStatusLabels[status]}</span>
              </header>
              <div className="budget-card-summary">
                <div>
                  <span>Cliente</span>
                  <strong>{client ? `${client.nombre} ${client.apellido}` : "Cliente no disponible"}</strong>
                  {client?.telefono && <small>{client.telefono}</small>}
                  {client?.direccion && <small>{client.direccion}</small>}
                </div>
                <div className="budget-card-total">
                  <span>Total</span>
                  <strong>{currencyFormatter.format(budget.total)}</strong>
                </div>
              </div>
              {budget.vigente_hasta && <p className="budget-card-validity">Vigente hasta {dateFormatter.format(new Date(`${budget.vigente_hasta}T00:00:00Z`))}</p>}
              <footer className="budget-card-actions">
                <button aria-label={`Ver ${budget.descripcion}`} className="budget-card-action" onClick={() => setViewingBudget(budget)} title="Ver presupuesto" type="button"><Eye size={15} /><span>Ver</span></button>
                <button aria-label={`Exportar ${budget.descripcion} a PDF`} className="budget-card-action budget-export-icon" disabled={exportingId === budget.idpresupuesto} onClick={() => void exportBudget(budget)} title="Exportar a PDF" type="button">{exportingId === budget.idpresupuesto ? <LoaderCircle aria-hidden="true" className="loading-spinner" size={15} /> : <FileDown size={15} />}<span>PDF</span></button>
                <button aria-label={`Editar ${budget.descripcion}`} className="budget-card-action" disabled={budget.estado === "aceptado"} onClick={() => startEdit(budget)} title={budget.estado === "aceptado" ? "Los presupuestos aceptados no se pueden modificar" : "Editar presupuesto"} type="button"><Pencil size={15} /><span>Editar</span></button>
                <button aria-label={`Eliminar ${budget.descripcion}`} className="budget-card-action budget-card-delete" onClick={() => { setError(""); setPendingDelete(budget); }} title="Eliminar presupuesto" type="button"><Trash2 size={15} /><span>Eliminar</span></button>
              </footer>
            </article>;
          }) : <p className="budget-cards-message">{query ? "No hay presupuestos que coincidan con la búsqueda." : "Todavía no hay presupuestos."}</p>}
      </div>

      {formOpen && (
        <div className="users-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeForm(); }}>
          <section aria-labelledby="budget-editor-title" aria-modal="true" className="users-modal budget-modal" role="dialog">
            <header className={`users-modal-heading modal-heading-${error ? "error" : "info"}`}>
              <div><span className="eyebrow">{editingBudget ? "MODIFICACIÓN" : "ALTA"}</span><h2 id="budget-editor-title">{editingBudget ? "Editar presupuesto" : "Nuevo presupuesto"}</h2><p>Datos del cliente, vigencia y detalle del presupuesto.</p></div>
              <button aria-label="Cerrar modal" className="users-icon-button" disabled={saving} onClick={closeForm} type="button"><X size={18} /></button>
            </header>
            <form className="budget-editor" onSubmit={submitForm}>
              <section className="budget-form-section">
                <div className="budget-section-heading"><h3>Cliente</h3><div className="budget-mode-toggle" role="group" aria-label="Modo de cliente">
                  <button aria-pressed={contactMode === "existing"} className={contactMode === "existing" ? "budget-mode-active" : ""} onClick={() => { setContactMode("existing"); setForm((current) => ({ ...current, idclientes: "" })); }} type="button">Buscar existente</button>
                  <button aria-pressed={contactMode === "new"} className={contactMode === "new" ? "budget-mode-active" : ""} onClick={() => { setContactMode("new"); setForm((current) => ({ ...current, idclientes: "" })); }} type="button">Nuevo cliente</button>
                </div></div>
                {contactMode === "existing" ? <div className="budget-client-picker">
                  <label className="budget-field">Buscar cliente<input onChange={(event) => setClientQuery(event.target.value)} placeholder="Nombre, apellido, teléfono o dirección" value={clientQuery} /></label>
                  <label className="budget-field">Cliente<select onChange={(event) => setForm((current) => ({ ...current, idclientes: event.target.value }))} required value={form.idclientes}>
                    <option value="">Seleccionar cliente</option>
                    {matchingClients.map((client) => <option key={client.idclientes} value={client.idclientes}>{client.nombre} {client.apellido} · {client.telefono}</option>)}
                  </select></label>
                  {selectedClient && <div className="budget-selected-client"><strong>{selectedClient.nombre} {selectedClient.apellido}</strong><span>{selectedClient.telefono}</span>{selectedClient.direccion && <span>{selectedClient.direccion}</span>}</div>}
                  {!clients.length && <p className="budget-inline-hint">No hay clientes guardados. Elegí “Nuevo cliente”.</p>}
                </div> : <div className="budget-client-fields">
                  <label className="budget-field">Nombre<input autoComplete="given-name" maxLength={80} onChange={(event) => setForm((current) => ({ ...current, nombre: event.target.value }))} required value={form.nombre} /></label>
                  <label className="budget-field">Apellido<input autoComplete="family-name" maxLength={80} onChange={(event) => setForm((current) => ({ ...current, apellido: event.target.value }))} required value={form.apellido} /></label>
                  <label className="budget-field budget-field-wide">Teléfono de contacto<input autoComplete="tel" maxLength={40} onChange={(event) => setForm((current) => ({ ...current, telefono: event.target.value }))} required type="tel" value={form.telefono} /></label>
                  <label className="budget-field budget-field-wide">Dirección del cliente (opcional)<input autoComplete="street-address" maxLength={240} onChange={(event) => setForm((current) => ({ ...current, direccion: event.target.value }))} value={form.direccion} /></label>
                </div>}
              </section>

              <section className="budget-form-section">
                <div className="budget-section-heading"><h3>Presupuesto</h3></div>
                <div className="budget-meta-fields">
                  <label className="budget-field">Descripción<input maxLength={500} onChange={(event) => setForm((current) => ({ ...current, descripcion: event.target.value }))} required value={form.descripcion} /></label>
                  <label className="budget-field">Fecha<input onChange={(event) => setForm((current) => ({ ...current, fecha: event.target.value }))} required type="date" value={form.fecha} /></label>
                  <label className="budget-field">Estado<select onChange={(event) => setForm((current) => ({ ...current, estado: event.target.value as BudgetStatus }))} value={form.estado}>
                    {Object.entries(budgetStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select></label>
                  <label className="budget-field">Vigente hasta<input min={form.fecha} onChange={(event) => setForm((current) => ({ ...current, vigente_hasta: event.target.value }))} type="date" value={form.vigente_hasta} /></label>
                </div>
              </section>

              <section className="budget-form-section">
                <div className="budget-section-heading"><h3>Productos</h3><button className="budget-add-line" disabled={!products.length} onClick={() => setForm((current) => ({ ...current, productos: [...current.productos, { idproducto: "", cantidad: 1 }] }))} type="button"><Plus size={14} /> Agregar producto</button></div>
                {form.productos.length ? <div className="budget-products-grid-scroll">
                  <table className="budget-products-grid">
                    <thead><tr><th>Producto</th><th>Cantidad</th><th>Valor unitario</th><th>Subtotal</th><th><span className="visually-hidden">Acciones</span></th></tr></thead>
                    <tbody>{form.productos.map((line, index) => {
                      const product = products.find((item) => item.idproducto === line.idproducto);
                      const lineTotal = (product?.Valor ?? 0) * (Number.isFinite(line.cantidad) ? line.cantidad : 0);
                      return <tr key={`${index}-${line.idproducto}`}>
                        <td><select aria-label="Producto" onChange={(event) => updateLine(index, { idproducto: event.target.value })} required value={line.idproducto}>
                          <option value="">Seleccionar producto</option>
                          {products.map((item) => <option key={item.idproducto} value={item.idproducto}>{item.descripcion}</option>)}
                        </select></td>
                        <td><input aria-label="Cantidad" min="0.01" onChange={(event) => updateLine(index, { cantidad: Number(event.target.value) })} required step="0.01" type="number" value={line.cantidad} /></td>
                        <td className="budget-grid-money">{product ? currencyFormatter.format(product.Valor) : "--"}</td>
                        <td className="budget-grid-money budget-grid-subtotal">{currencyFormatter.format(lineTotal)}</td>
                        <td><button aria-label="Quitar producto" className="users-icon-button users-delete-button" onClick={() => setForm((current) => ({ ...current, productos: current.productos.filter((_, lineIndex) => lineIndex !== index) }))} title="Quitar producto" type="button"><Trash2 size={15} /></button></td>
                      </tr>;
                    })}</tbody>
                  </table>
                </div> : <p className="budget-inline-hint">Agregá al menos un producto al presupuesto.</p>}
              </section>

              <section className="budget-form-section">
                <div className="budget-section-heading"><h3>Servicios</h3><button className="budget-add-line" disabled={!services.length} onClick={() => setForm((current) => ({ ...current, servicios: [...current.servicios, { idservicio: "", cantidad: 1 }] }))} type="button"><Plus size={14} /> Agregar servicio</button></div>
                {form.servicios.length ? <div className="budget-products-grid-scroll">
                  <table className="budget-products-grid">
                    <thead><tr><th>Servicio</th><th>Cantidad</th><th>Valor unitario</th><th>Subtotal</th><th><span className="visually-hidden">Acciones</span></th></tr></thead>
                    <tbody>{form.servicios.map((line, index) => {
                      const service = services.find((item) => item.idservicio === line.idservicio);
                      const lineTotal = (service?.Valor ?? 0) * (Number.isFinite(line.cantidad) ? line.cantidad : 0);
                      return <tr key={`${index}-${line.idservicio}`}>
                        <td><select aria-label="Servicio" onChange={(event) => updateServiceLine(index, { idservicio: event.target.value })} required value={line.idservicio}>
                          <option value="">Seleccionar servicio</option>
                          {services.map((item) => <option key={item.idservicio} value={item.idservicio}>{item.descripcion} · {item.unidad}</option>)}
                        </select></td>
                        <td><input aria-label="Cantidad de servicios" min="0.01" onChange={(event) => updateServiceLine(index, { cantidad: Number(event.target.value) })} required step="0.01" type="number" value={line.cantidad} /></td>
                        <td className="budget-grid-money">{service ? currencyFormatter.format(service.Valor) : "--"}</td>
                        <td className="budget-grid-money budget-grid-subtotal">{currencyFormatter.format(lineTotal)}</td>
                        <td><button aria-label="Quitar servicio" className="users-icon-button users-delete-button" onClick={() => setForm((current) => ({ ...current, servicios: current.servicios.filter((_, lineIndex) => lineIndex !== index) }))} title="Quitar servicio" type="button"><Trash2 size={15} /></button></td>
                      </tr>;
                    })}</tbody>
                  </table>
                </div> : <p className="budget-inline-hint">Agregá servicios si corresponde.</p>}
                {!services.length && <p className="budget-inline-hint">No hay servicios disponibles en el catálogo.</p>}
                <div className="budget-grand-total"><span>Total del presupuesto</span><strong>{currencyFormatter.format(formTotal)}</strong></div>
              </section>

              {error && <p className="users-message users-message-error" role="alert">{error}</p>}
              <div className="user-editor-actions">
                <button className="users-cancel-button" disabled={saving} onClick={closeForm} type="button">Cancelar</button>
                <button className="users-save-button" disabled={saving} type="submit">{saving && <LoaderCircle aria-hidden="true" className="loading-spinner" size={14} />}{saving ? "Guardando..." : "Guardar presupuesto"}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {stockApproval && <div className="users-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setStockApproval(null); }}>
        <section aria-labelledby="budget-stock-title" aria-modal="true" className="users-modal" role="dialog">
          <header className="users-modal-heading modal-heading-warning">
            <div><span className="eyebrow">APROBACIÓN DEL PRESUPUESTO</span><h2 id="budget-stock-title">¿Usar productos del stock?</h2><p>El inventario se descontará solo si confirmás su uso.</p></div>
            <button aria-label="Volver al presupuesto" className="users-icon-button" onClick={() => setStockApproval(null)} type="button"><X size={18} /></button>
          </header>
          <div className="delete-confirmation">
            <div className="budget-stock-lines">
              {stockApproval.map((item) => {
                const faltante = Math.max(0, item.cantidad - item.cantidadADescontar);
                return <div className="budget-stock-line" key={item.idproducto}>
                  <strong>{item.descripcion}</strong>
                  <span>Necesario: {quantityFormatter.format(item.cantidad)} · Disponible: {quantityFormatter.format(item.disponible)}</span>
                  <small>{item.cantidadADescontar > 0
                    ? faltante > 0
                      ? `Se descontarán ${quantityFormatter.format(item.cantidadADescontar)}; faltan ${quantityFormatter.format(faltante)} unidades.`
                      : `Se descontarán ${quantityFormatter.format(item.cantidadADescontar)} unidades.`
                    : "Sin unidades disponibles en stock."}</small>
                </div>;
              })}
            </div>
            <div className="user-editor-actions">
              <button className="users-cancel-button" onClick={() => setStockApproval(null)} type="button">Volver al presupuesto</button>
              <button className="users-cancel-button" onClick={() => void saveBudget(false)} type="button">Aprobar sin usar stock</button>
              {stockApproval.some((item) => item.cantidadADescontar > 0)
                ? <button className="users-save-button" onClick={() => void saveBudget(true)} type="button">Usar stock disponible y aprobar</button>
                : <button className="users-save-button" onClick={() => void saveBudget(false)} type="button">Aprobar presupuesto</button>}
            </div>
          </div>
        </section>
      </div>}

      {pendingDelete && <div className="users-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !deleting) setPendingDelete(null); }}>
        <section aria-labelledby="budget-delete-title" aria-modal="true" className="users-modal" role="alertdialog">
          <header className={`users-modal-heading modal-heading-${error ? "error" : "warning"}`}><div><h2 id="budget-delete-title">Eliminar presupuesto</h2><p>Esta acción no se puede deshacer.</p></div><button aria-label="Cerrar modal" className="users-icon-button" disabled={deleting} onClick={() => setPendingDelete(null)} type="button"><X size={17} /></button></header>
          <div className="delete-confirmation"><p>¿Querés eliminar <strong>{pendingDelete.descripcion}</strong>?</p>{error && <p className="users-message users-message-error" role="alert">{error}</p>}<div className="user-editor-actions"><button className="users-cancel-button" disabled={deleting} onClick={() => setPendingDelete(null)} type="button">Cancelar</button><button className="users-confirm-delete" disabled={deleting} onClick={() => void confirmDelete()} type="button">{deleting && <LoaderCircle aria-hidden="true" className="loading-spinner" size={14} />}{deleting ? "Eliminando..." : "Eliminar presupuesto"}</button></div></div>
        </section>
      </div>}

      {viewingBudget && (() => {
        const client = clients.find((item) => item.idclientes === viewingBudget.idclientes);
        const lines = [
          ...viewingBudget.productos.map((item) => ({
            id: item.idproducto,
            descripcion: item.descripcion_producto,
            cantidad: item.cantidad,
            valorUnitario: item.valor_unitario,
            valorTotal: item.valor_total,
          })),
          ...(viewingBudget.servicios ?? []).map((item) => ({
            id: item.idservicio,
            descripcion: `${item.descripcion_servicio} (${item.unidad_servicio})`,
            cantidad: item.cantidad,
            valorUnitario: item.valor_unitario,
            valorTotal: item.valor_total,
          })),
        ];
        return <div className="users-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setViewingBudget(null); }}>
          <section aria-labelledby="budget-view-title" aria-modal="true" className="users-modal budget-view-modal" ref={budgetViewDialog} role="dialog" tabIndex={-1}>
            <header className="users-modal-heading modal-heading-warning">
              <div><span className="eyebrow">VISTA PREVIA PARA CLIENTE</span><h2 id="budget-view-title">Presupuesto</h2><p>{viewingBudget.descripcion}</p></div>
              <button aria-label="Cerrar vista" className="users-icon-button" onClick={() => setViewingBudget(null)} type="button"><X size={18} /></button>
            </header>
            <div className="budget-view-content">
              <div className="budget-view-brand"><strong>CON100CIAELECTRICA</strong><span>PROPUESTA COMERCIAL</span></div>
              <div className="budget-view-info">
                <div><span>CLIENTE</span><strong>{client ? `${client.nombre} ${client.apellido}` : "Cliente no disponible"}</strong><small>{client?.telefono ?? ""}</small>{client?.direccion && <small>{client.direccion}</small>}</div>
                <div><span>FECHA DEL PRESUPUESTO</span><strong>{dateFormatter.format(new Date(`${viewingBudget.fecha}T00:00:00Z`))}</strong><small>N° {viewingBudget.idpresupuesto.slice(0, 8).toUpperCase()}</small></div>
              </div>
              <p className="budget-view-status">Estado: <strong>{budgetStatusLabels[viewingBudget.estado ?? "borrador"]}</strong>{viewingBudget.vigente_hasta && <> · Vigente hasta {dateFormatter.format(new Date(`${viewingBudget.vigente_hasta}T00:00:00Z`))}</>}</p>
              <div className="budget-view-table-scroll"><table className="budget-view-table">
                <thead><tr><th>Producto o servicio</th><th>Cantidad</th><th>Valor unitario</th><th>Subtotal</th></tr></thead>
                <tbody>{lines.map((item, index) => <tr key={`${item.id}-${index}`}>
                  <td>{item.descripcion}</td><td>{item.cantidad}</td><td>{currencyFormatter.format(item.valorUnitario)}</td><td>{currencyFormatter.format(item.valorTotal)}</td>
                </tr>)}</tbody>
                <tfoot><tr><td colSpan={3}>TOTAL DEL PRESUPUESTO</td><td>{currencyFormatter.format(viewingBudget.total)}</td></tr></tfoot>
              </table></div>
              <footer className="budget-view-footer"><span>Gracias por confiar en Con100ciaElectrica.</span><button className="users-save-button" disabled={exportingId === viewingBudget.idpresupuesto} onClick={() => void exportBudget(viewingBudget)} type="button">{exportingId === viewingBudget.idpresupuesto ? <LoaderCircle aria-hidden="true" className="loading-spinner" size={15} /> : <Download size={15} />}{exportingId === viewingBudget.idpresupuesto ? "Preparando PDF..." : "Exportar a PDF"}</button></footer>
            </div>
          </section>
        </div>;
      })()}
    </section>
  );
}