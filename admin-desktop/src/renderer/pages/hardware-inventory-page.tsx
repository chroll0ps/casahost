import * as Dialog from "@radix-ui/react-dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  Boxes,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  HardDrive,
  MoreHorizontal,
  Package,
  Plus,
  RefreshCw,
  Search,
  Wrench,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { AdminShell } from "../components/layout/admin-shell";
import { ConfirmDialog } from "../components/ui/confirm-dialog";
import { useApplicationPlatform } from "../hooks/use-application-platform";
import {
  useHardwareInventoryQuery,
  useHousesQuery,
} from "../hooks/use-platform-queries";
import {
  RepositoryError,
  type HardwareAsset,
  type HardwareAssetFilters,
  type HardwareAssetStatus,
  type HardwareAssetType,
} from "../repositories/interfaces";
import hardwareIdentityGrid from "../assets/images/hardware-inventory-identity-grid.png";
import "./hardware-inventory-page.css";

const hardwareTypes: readonly { value: HardwareAssetType; label: string }[] = [
  { value: "RASPBERRY_PI", label: "Raspberry Pi" },
  { value: "ESP32", label: "ESP32" },
  { value: "CASAHOST_BOX", label: "CASAHOST Box" },
  { value: "GATEWAY", label: "Gateway" },
  { value: "RELAY_MODULE", label: "Relay Module" },
  { value: "IR_BLASTER", label: "IR Blaster" },
  { value: "SENSOR_MODULE", label: "Sensor Module" },
];
const statuses: readonly { value: HardwareAssetStatus; label: string }[] = [
  { value: "IN_STOCK", label: "In Stock" },
  { value: "INSTALLED", label: "Installed" },
  { value: "MAINTENANCE", label: "Maintenance" },
  { value: "RETIRED", label: "Retired" },
];

const assetSchema = z.object({
  assetName: z.string().trim().min(1, "Asset name is required.").max(255),
  hardwareType: z.enum([
    "RASPBERRY_PI",
    "ESP32",
    "CASAHOST_BOX",
    "GATEWAY",
    "RELAY_MODULE",
    "IR_BLASTER",
    "SENSOR_MODULE",
  ]),
  model: z.string().trim().max(150).optional(),
  manufacturer: z.string().trim().max(150).optional(),
  hardwareUid: z
    .string()
    .trim()
    .min(1, "Serial / Hardware UID is required.")
    .max(150),
  macAddress: z
    .string()
    .trim()
    .regex(
      /^$|^(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/,
      "Use AA:BB:CC:DD:EE:FF format.",
    )
    .optional(),
  firmwareVersion: z.string().trim().max(100).optional(),
  hardwareRevision: z.string().trim().max(100).optional(),
  notes: z.string().trim().max(2000).optional(),
  purchaseDate: z.string().optional(),
  vendor: z.string().trim().max(150).optional(),
  purchaseReference: z.string().trim().max(150).optional(),
  cost: z.string().optional(),
  status: z.enum(["IN_STOCK", "INSTALLED", "MAINTENANCE", "RETIRED"]),
});
type AssetForm = z.infer<typeof assetSchema>;

function assetLabel(type: HardwareAssetType) {
  return hardwareTypes.find((item) => item.value === type)?.label ?? type;
}
function statusLabel(status: HardwareAssetStatus) {
  return statuses.find((item) => item.value === status)?.label ?? status;
}
function relativeTime(value?: string) {
  if (!value) return "—";
  const elapsed = Math.max(0, Date.now() - new Date(value).getTime());
  const minutes = Math.floor(elapsed / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}
function formatUptime(seconds?: number) {
  if (seconds === undefined) return "Not reported";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${days}d ${hours}h ${minutes}m`;
}
const hardwareImagePosition: Record<HardwareAssetType, number> = {
  RASPBERRY_PI: 0,
  ESP32: 1,
  CASAHOST_BOX: 2,
  GATEWAY: 3,
  RELAY_MODULE: 4,
  IR_BLASTER: 5,
  SENSOR_MODULE: 6,
};
function HardwareThumb({
  type,
  size = "small",
}: {
  readonly type: HardwareAssetType;
  readonly size?: "small" | "large";
}) {
  const position = hardwareImagePosition[type] ?? 6;
  const column = position % 4;
  const row = Math.floor(position / 4);
  return (
    <span
      aria-hidden="true"
      className={`hardware-thumb hardware-thumb--${type.toLowerCase()} hardware-thumb--${size}`}
      style={{
        backgroundImage: `url(${hardwareIdentityGrid})`,
        backgroundSize: "400% 200%",
        backgroundPosition: `${column * 33.333}% ${row * 100}%`,
      }}
    />
  );
}



function KpiIcon({
  kind,
}: {
  readonly kind: "total" | "stock" | "installed" | "maintenance" | "retired";
}) {
  const Icon =
    kind === "total"
      ? HardDrive
      : kind === "stock"
        ? Boxes
        : kind === "installed"
          ? Package
          : kind === "maintenance"
            ? Wrench
            : Archive;
  return (
    <span className="hardware-kpi-icon">
      <Icon size={19} strokeWidth={1.7} />
    </span>
  );
}

function HardwarePagination({
  page,
  totalPages,
  totalElements,
  size,
  shown,
  onPageChange,
  onSizeChange,
}: {
  readonly page: number;
  readonly totalPages: number;
  readonly totalElements: number;
  readonly size: number;
  readonly shown: number;
  readonly onPageChange: (page: number) => void;
  readonly onSizeChange: (size: number) => void;
}) {
  const from = totalElements === 0 ? 0 : page * size + 1;
  const to =
    totalElements === 0 ? 0 : Math.min(totalElements, page * size + shown);
  const pageButtons = Array.from(
    new Set([0, page, Math.max(0, totalPages - 1)]),
  ).sort((a, b) => a - b);
  return (
    <footer className="hardware-pagination">
      <span>
        Showing {from} to {to} of {totalElements} results
      </span>
      <div className="hardware-page-controls">
        <button
          type="button"
          aria-label="Previous page"
          disabled={page === 0}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft size={13} />
        </button>
        {pageButtons.map((pageNumber, index) => (
          <span key={pageNumber} className="hardware-page-button-group">
            {index > 0 && pageNumber > pageButtons[index - 1]! + 1 && <i>…</i>}
            <button
              type="button"
              className={pageNumber === page ? "is-current" : ""}
              onClick={() => onPageChange(pageNumber)}
            >
              {pageNumber + 1}
            </button>
          </span>
        ))}
        <button
          type="button"
          aria-label="Next page"
          disabled={page >= totalPages - 1}
          onClick={() => onPageChange(page + 1)}
        >
          <ChevronRight size={13} />
        </button>
      </div>
      <label className="hardware-page-size">
        <span className="sr-only">Rows per page</span>
        <select
          value={size}
          onChange={(event) => onSizeChange(Number(event.target.value))}
        >
          <option value={8}>8 per page</option>
          <option value={16}>16 per page</option>
          <option value={24}>24 per page</option>
        </select>
        <ChevronDown size={12} />
      </label>
    </footer>
  );
}

function AddHardwareDialog({
  open,
  onOpenChange,
  onSaved,
  asset,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved: (asset: HardwareAsset) => void;
  readonly asset?: HardwareAsset | null;
}) {
  const { services } = useApplicationPlatform();
  const form = useForm<AssetForm>({
    resolver: zodResolver(assetSchema),
    defaultValues: {
      hardwareType: "RASPBERRY_PI",
      assetName: "",
      hardwareUid: "",
      model: "",
      manufacturer: "",
      macAddress: "",
      firmwareVersion: "",
      hardwareRevision: "",
      notes: "",
      purchaseDate: "",
      vendor: "",
      purchaseReference: "",
      cost: "",
      status: "IN_STOCK",
    },
  });
  useEffect(() => {
    if (!open) return;
    form.reset(
      asset
        ? {
            assetName: asset.assetName,
            hardwareType: asset.hardwareType,
            hardwareUid: asset.hardwareUid,
            model: asset.model ?? "",
            manufacturer: asset.manufacturer ?? "",
            macAddress: asset.macAddress ?? "",
            firmwareVersion: asset.firmwareVersion ?? "",
            hardwareRevision: asset.hardwareRevision ?? "",
            notes: asset.notes ?? "",
            purchaseDate: asset.purchaseDate ?? "",
            vendor: asset.vendor ?? "",
            purchaseReference: asset.purchaseReference ?? "",
            cost: asset.cost === undefined ? "" : String(asset.cost),
            status: asset.status,
          }
        : {
            hardwareType: "RASPBERRY_PI",
            assetName: "",
            hardwareUid: "",
            model: "",
            manufacturer: "",
            macAddress: "",
            firmwareVersion: "",
            hardwareRevision: "",
            notes: "",
            purchaseDate: "",
            vendor: "",
            purchaseReference: "",
            cost: "",
            status: "IN_STOCK",
          },
    );
  }, [asset, form, open]);
  const mutation = useMutation({
    mutationFn: async (values: AssetForm) => {
      const raw = {
        ...values,
        cost: values.cost ? Number(values.cost) : undefined,
        status: values.status,
        hardwareUid: values.hardwareUid.trim().toUpperCase(),
      };
      const payload = Object.fromEntries(
        Object.entries(raw).filter(
          ([, value]) => value !== undefined && value !== "",
        ),
      ) as import("../repositories/interfaces").CreateHardwareAssetInput;
      return asset
        ? services.hardwareInventory.update(asset.id, payload)
        : services.hardwareInventory.create(payload);
    },
    onSuccess: (saved) => {
      onSaved(saved);
      form.reset();
      onOpenChange(false);
    },
    onError: (error: Error) => {
      if (error instanceof RepositoryError && error.code === "CONFLICT")
        form.setError(
          "hardwareUid",
          { message: error.message },
          { shouldFocus: true },
        );
      else form.setError("root", { message: error.message });
    },
  });
  const errors = form.formState.errors;
  const title = asset ? "Edit Hardware Asset" : "Add Hardware Asset";
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="hardware-overlay" />
        <Dialog.Content
          className="hardware-dialog"
          aria-describedby="hardware-dialog-description"
        >
          <header>
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.Description id="hardware-dialog-description">
                {asset
                  ? "Update the metadata for this physical asset."
                  : "Register a new physical hardware asset in the CASAHOST inventory."}
              </Dialog.Description>
            </div>
            <Dialog.Close aria-label={`Close ${title}`}>
              <X size={16} />
            </Dialog.Close>
          </header>
          <form
            onSubmit={(event) => {
              void form.handleSubmit((values) => mutation.mutate(values))(
                event,
              );
            }}
          >
            <section>
              <h3>Hardware Information</h3>
              <div className="hardware-form-grid">
                <label>
                  <span>Asset Name *</span>
                  <input
                    autoFocus
                    placeholder="e.g., Raspberry Pi #RPI-0100"
                    {...form.register("assetName")}
                  />
                  {errors.assetName && (
                    <em role="alert">{errors.assetName.message}</em>
                  )}
                </label>
                <label>
                  <span>Hardware Type *</span>
                  <select {...form.register("hardwareType")}>
                    {hardwareTypes.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Model</span>
                  <input
                    placeholder="e.g., Raspberry Pi 4B (4GB)"
                    {...form.register("model")}
                  />
                </label>
                <label>
                  <span>Manufacturer</span>
                  <input
                    placeholder="e.g., Raspberry Pi"
                    {...form.register("manufacturer")}
                  />
                </label>
                <label>
                  <span>Serial / Hardware UID *</span>
                  <input
                    placeholder="e.g., RPI-93A1B2C4"
                    {...form.register("hardwareUid")}
                  />
                  {errors.hardwareUid && (
                    <em role="alert">{errors.hardwareUid.message}</em>
                  )}
                </label>
                <label>
                  <span>MAC Address</span>
                  <input
                    placeholder="e.g., DC:A6:32:11:4B:7E"
                    {...form.register("macAddress")}
                  />
                  {errors.macAddress && (
                    <em role="alert">{errors.macAddress.message}</em>
                  )}
                </label>
                <label>
                  <span>Firmware Version</span>
                  <input
                    placeholder="e.g., 1.2.4"
                    {...form.register("firmwareVersion")}
                  />
                </label>
                <label>
                  <span>Hardware Revision</span>
                  <input
                    placeholder="e.g., Rev 1.1"
                    {...form.register("hardwareRevision")}
                  />
                </label>
              </div>
            </section>
            <section>
              <h3>Lifecycle &amp; Status</h3>
              <div className="hardware-status-form-row">
                <label>
                  <span>Status *</span>
                  <select {...form.register("status")}>
                    {statuses.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="hardware-lifecycle-guide">
                  <div>
                    <strong>In Stock</strong>
                    <span>Available for deployment</span>
                  </div>
                  <div>
                    <strong>Installed</strong>
                    <span>Deployed in a property</span>
                  </div>
                  <div>
                    <strong>Maintenance</strong>
                    <span>Under maintenance</span>
                  </div>
                  <div>
                    <strong>Retired</strong>
                    <span>Retired / decommissioned</span>
                  </div>
                </div>
              </div>
              <label>
                <span>Notes (Optional)</span>
                <textarea
                  rows={3}
                  placeholder="Add any notes about this asset..."
                  {...form.register("notes")}
                />
              </label>
            </section>
            <section>
              <h3>Additional Information</h3>
              <div className="hardware-form-grid">
                <label>
                  <span>Purchase Date</span>
                  <input type="date" {...form.register("purchaseDate")} />
                </label>
                <label>
                  <span>Supplier / Vendor</span>
                  <input
                    placeholder="e.g., CASAHOST"
                    {...form.register("vendor")}
                  />
                </label>
                <label>
                  <span>Purchase Reference</span>
                  <input
                    placeholder="e.g., PO-2025-00123"
                    {...form.register("purchaseReference")}
                  />
                </label>
                <label>
                  <span>Cost (Optional)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    {...form.register("cost")}
                  />
                </label>
              </div>
            </section>
            {errors.root && (
              <em role="alert" className="hardware-form-error">
                {errors.root.message}
              </em>
            )}
            <footer>
              <Dialog.Close type="button">Cancel</Dialog.Close>
              <button type="submit" disabled={mutation.isPending}>
                {mutation.isPending
                  ? "Saving…"
                  : asset
                    ? "Save Changes"
                    : "Save Asset"}
              </button>
            </footer>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function HardwareDetails({
  asset,
  onClose,
  onTransition,
  onDelete,
  onEdit,
  onViewController,
}: {
  readonly asset: HardwareAsset;
  readonly onClose: () => void;
  readonly onTransition: (status: HardwareAssetStatus) => void;
  readonly onDelete: () => void;
  readonly onEdit: () => void;
  readonly onViewController: () => void;
}) {
  const [tab, setTab] = useState<
    "overview" | "controllers" | "devices" | "history"
  >("overview");
  const availability = asset.controllerAvailability
    ? asset.controllerAvailability === "ONLINE"
      ? "Online"
      : "Offline"
    : "Not reported";
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="hardware-detail-overlay" />
        <Dialog.Content
          className="hardware-detail-drawer"
          aria-describedby="hardware-detail-description"
        >
          <header className="hardware-detail-header">
            <div>
              <Dialog.Title>{asset.assetName}</Dialog.Title>
              <Dialog.Description id="hardware-detail-description">
                {assetLabel(asset.hardwareType)} · {asset.hardwareUid}
              </Dialog.Description>
            </div>
            <Dialog.Close aria-label="Close hardware details">
              <X size={16} />
            </Dialog.Close>
          </header>
          <div className="hardware-details">
            <div className="hardware-detail-status">
              <span
                className={`hardware-status hardware-status--${asset.status.toLowerCase()}`}
              >
                {statusLabel(asset.status)}
              </span>
              <span>
                {asset.controllerNodeId ? "Deployed" : "Warehouse stock"}
              </span>
            </div>
            <div
              className="hardware-detail-tabs"
              role="tablist"
              aria-label="Hardware asset details"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === "overview"}
                onClick={() => setTab("overview")}
              >
                Overview
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "controllers"}
                onClick={() => setTab("controllers")}
              >
                Controllers
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "devices"}
                onClick={() => setTab("devices")}
              >
                Devices
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "history"}
                onClick={() => setTab("history")}
              >
                History
              </button>
            </div>
            {tab === "overview" && (
              <>
                <section className="hardware-drawer-section">
                  <h3>Hardware</h3>
                  <div className="hardware-detail-hardware-layout">
                    <HardwareThumb type={asset.hardwareType} size="large" />
                    <dl>
                      <div>
                        <dt>Type</dt>
                        <dd>{assetLabel(asset.hardwareType)}</dd>
                      </div>
                      <div>
                        <dt>Model</dt>
                        <dd>{asset.model || "Not specified"}</dd>
                      </div>
                      <div>
                        <dt>Serial / UID</dt>
                        <dd>{asset.hardwareUid}</dd>
                      </div>
                      <div>
                        <dt>MAC Address</dt>
                        <dd>{asset.macAddress || "Not applicable"}</dd>
                      </div>
                      <div>
                        <dt>Firmware</dt>
                        <dd>{asset.firmwareVersion || "Not specified"}</dd>
                      </div>
                    </dl>
                  </div>
                </section>
                <section className="hardware-drawer-section">
                  <h3>Deployment</h3>
                  <dl>
                    <div>
                      <dt>Client Account</dt>
                      <dd>{asset.clientAccountName || "Not reported"}</dd>
                    </div>
                    <div>
                      <dt>Property</dt>
                      <dd>{asset.propertyName || "Unassigned"}</dd>
                    </div>
                    <div>
                      <dt>Controller Node</dt>
                      <dd>{asset.controllerName || "Unassigned"}</dd>
                    </div>
                    <div>
                      <dt>Assigned On</dt>
                      <dd>
                        {asset.assignedAt
                          ? new Date(asset.assignedAt).toLocaleString()
                          : "Not assigned"}
                      </dd>
                    </div>
                  </dl>
                </section>
                <section>
                  <h3>
                    Controller status{" "}
                    <span
                      className={`hardware-dot hardware-dot--${availability.toLowerCase().replace(" ", "-")}`}
                    >
                      {availability}
                    </span>
                  </h3>
                  <dl className="hardware-status-list">
                    <div>
                      <dt>Connectivity</dt>
                      <dd>{availability}</dd>
                    </div>
                    <div>
                      <dt>Last seen</dt>
                      <dd>
                        {asset.lastSeenAt
                          ? new Date(asset.lastSeenAt).toLocaleString()
                          : "Not reported"}
                      </dd>
                    </div>
                    <div>
                      <dt>Associated devices</dt>
                      <dd>{asset.associatedDeviceCount ?? 0}</dd>
                    </div>
                    <div>
                      <dt>Configuration</dt>
                      <dd>
                        Desired v{asset.desiredConfigurationVersion ?? "—"} ·
                        Applied v{asset.appliedConfigurationVersion ?? "—"}
                      </dd>
                    </div>
                    <div>
                      <dt>Uptime</dt>
                      <dd>{formatUptime(asset.uptimeSeconds)}</dd>
                    </div>
                  </dl>
                </section>
                <section className="hardware-associated-overview">
                  <h3>
                    Associated Devices ({asset.associatedDeviceCount ?? 0})
                  </h3>
                  {asset.associatedDevices &&
                  asset.associatedDevices.length > 0 ? (
                    <ul className="hardware-associated-list">
                      {asset.associatedDevices.slice(0, 3).map((device) => (
                        <li key={device.id}>
                          <strong>{device.displayName}</strong>
                          <span>{device.deviceType}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>No logical devices associated.</p>
                  )}
                  {(asset.associatedDeviceCount ?? 0) > 3 && (
                    <button
                      type="button"
                      className="hardware-view-devices"
                      onClick={() => setTab("devices")}
                    >
                      View all devices
                    </button>
                  )}
                </section>
              </>
            )}
            {tab === "controllers" && (
              <section className="hardware-tab-state">
                <h3>{asset.controllerName || "No controller linked"}</h3>
                <p>
                  {asset.controllerNodeId
                    ? `ControllerNode #${asset.controllerNodeId} is the deployment authority for this physical asset.`
                    : "This asset is not attached to a ControllerNode. Simulation nodes never consume inventory."}
                </p>
                {asset.controllerNodeId && (
                  <button type="button" onClick={onViewController}>
                    View Controller
                  </button>
                )}
              </section>
            )}
            {tab === "devices" && (
              <section className="hardware-tab-state">
                <h3>Associated Devices ({asset.associatedDeviceCount ?? 0})</h3>
                {asset.associatedDevices &&
                asset.associatedDevices.length > 0 ? (
                  <ul className="hardware-associated-list">
                    {asset.associatedDevices.map((device) => (
                      <li key={device.id}>
                        <strong>{device.displayName}</strong>
                        <span>{device.deviceType}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>
                    No logical devices are currently associated with this
                    controller. Logical devices remain separate from physical
                    inventory.
                  </p>
                )}
              </section>
            )}
            {tab === "history" && (
              <section className="hardware-tab-state">
                <h3>Asset timeline</h3>
                <ul className="hardware-history-list">
                  <li>
                    <strong>Created</strong>
                    <span>
                      {asset.createdAt
                        ? new Date(asset.createdAt).toLocaleString()
                        : "Not reported"}
                    </span>
                  </li>
                  <li>
                    <strong>Last metadata update</strong>
                    <span>
                      {asset.updatedAt
                        ? new Date(asset.updatedAt).toLocaleString()
                        : "Not reported"}
                    </span>
                  </li>
                  <li>
                    <strong>Audit stream</strong>
                    <span>
                      Lifecycle audit events are available from the admin audit
                      API.
                    </span>
                  </li>
                </ul>
              </section>
            )}
            <section>
              <h3>Actions</h3>
              <div className="hardware-detail-actions">
                <button
                  type="button"
                  disabled={!asset.controllerNodeId}
                  onClick={onViewController}
                >
                  View Controller
                </button>
                <button type="button" onClick={onEdit}>
                  Edit Asset
                </button>
                <button
                  type="button"
                  className="danger hardware-action-retire"
                  disabled={asset.status === "RETIRED"}
                  onClick={() => onTransition("RETIRED")}
                >
                  Retire Asset
                </button>
              </div>
              <details className="hardware-secondary-actions">
                <summary>More lifecycle actions</summary>
                {asset.status !== "RETIRED" && (
                  <button
                    type="button"
                    onClick={() =>
                      onTransition(
                        asset.status === "MAINTENANCE"
                          ? "IN_STOCK"
                          : "MAINTENANCE",
                      )
                    }
                  >
                    {asset.status === "MAINTENANCE"
                      ? "Return to stock"
                      : "Move to maintenance"}
                  </button>
                )}
                {!asset.controllerNodeId && asset.status !== "INSTALLED" && (
                  <button type="button" className="danger" onClick={onDelete}>
                    Delete safe asset
                  </button>
                )}
              </details>
            </section>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function HardwareInventoryPage() {
  const { services } = useApplicationPlatform();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [filters, setFilters] = useState<HardwareAssetFilters>({
    page: 0,
    size: 8,
  });
  const [selected, setSelected] = useState<HardwareAsset | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<HardwareAsset | null>(null);
  const [deleteAsset, setDeleteAsset] = useState<HardwareAsset | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const initialSelectionApplied = useRef(false);
  const query = useHardwareInventoryQuery(filters);
  const propertiesQuery = useHousesQuery({ page: 1, pageSize: 100 });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["hardware-inventory"] });
  const transition = useMutation({
    mutationFn: ({ id, status }: { id: number; status: HardwareAssetStatus }) =>
      services.hardwareInventory.transition(id, status),
    onSuccess: (asset) => {
      setSelected(asset);
      void refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: number) => services.hardwareInventory.delete(id),
    onSuccess: () => {
      setDeleteAsset(null);
      setSelected(null);
      void refresh();
    },
  });
  const counts = query.data?.counts ?? {
    total: 0,
    inStock: 0,
    installed: 0,
    maintenance: 0,
    retired: 0,
  };
  const updateFilter = (key: keyof HardwareAssetFilters, value: string) =>
    setFilters((current) => ({
      ...current,
      page: 0,
      [key]: value ? (key === "propertyId" ? Number(value) : value) : undefined,
    }));
  const activeFilterCount = [
    filters.search,
    filters.hardwareType,
    filters.status,
    filters.propertyId,
  ].filter(Boolean).length;
  const rows = useMemo(() => query.data?.content ?? [], [query.data]);
  useEffect(() => {
    if (!initialSelectionApplied.current && rows[0]) {
      setSelected(rows[0]);
      initialSelectionApplied.current = true;
    }
  }, [rows]);
  if (query.isPending)
    return (
      <AdminShell
        title="Devices · Inventory"
        subtitle="Physical hardware inventory"
        searchPlaceholder="Search assets, UID, model, or manufacturer…"
        activeItem="Devices"
        shellClassName="hardware-shell"
      >
        <div
          className="hardware-state-loading"
          aria-label="Loading device inventory"
          style={{ minHeight: "60vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}
          role="status"
        >
          <RefreshCw size={28} style={{ animation: "spin 1s linear infinite", color: "#ff5a0a" }} />
          <h2 style={{ fontSize: 14, fontWeight: 700, margin: "12px 0 4px", color: "#17191d" }}>Loading Hardware Inventory</h2>
          <p style={{ fontSize: 11, color: "#6b7280", margin: 0 }}>Fetching physical hardware assets, models, and deployment status…</p>
        </div>
      </AdminShell>
    );
  if (query.isError)
    return (
      <AdminShell
        title="Devices · Inventory"
        subtitle="Physical hardware inventory"
        searchPlaceholder="Search assets, UID, model, or manufacturer…"
        activeItem="Devices"
        shellClassName="hardware-shell"
      >
        <div className="hardware-state-page" role="alert">
          <h1>Inventory unavailable</h1>
          <p>
            {query.error instanceof Error
              ? query.error.message
              : "The inventory service could not be reached."}
          </p>
          <button type="button" onClick={() => void query.refetch()}>
            Retry inventory
          </button>
        </div>
      </AdminShell>
    );
  return (
    <AdminShell
      title="Devices · Inventory"
      subtitle="Track, deploy, and maintain the physical CASAHOST hardware fleet."
      searchPlaceholder="Search assets, UID, model, or manufacturer…"
      activeItem="Devices"
      shellClassName="hardware-shell"
    >
      <div className="hardware-page">
        <header className="hardware-page-header">
          <div>
            <span className="hardware-eyebrow">Devices / Inventory</span>
            <h1>Devices Inventory</h1>
            <p>
              Track, deploy, and maintain the physical CASAHOST hardware fleet.
            </p>
          </div>
          <button
            type="button"
            className="hardware-primary"
            onClick={() => setAddOpen(true)}
          >
            <Plus size={16} /> Add Hardware Asset
          </button>
        </header>
        <section
          className="hardware-kpis"
          aria-label="Hardware inventory summary"
        >
          <article className="hardware-kpi hardware-kpi--total">
            <KpiIcon kind="total" />
            <span>Total Assets</span>
            <strong>{counts.total}</strong>
            <small>All hardware assets</small>
          </article>
          <article className="hardware-kpi hardware-kpi--stock">
            <KpiIcon kind="stock" />
            <span>In Stock</span>
            <strong>{counts.inStock}</strong>
            <small>Available for deployment</small>
          </article>
          <article className="hardware-kpi hardware-kpi--installed">
            <KpiIcon kind="installed" />
            <span>Installed</span>
            <strong>{counts.installed}</strong>
            <small>Deployed in properties</small>
          </article>
          <article className="hardware-kpi hardware-kpi--maintenance">
            <KpiIcon kind="maintenance" />
            <span>Maintenance</span>
            <strong>{counts.maintenance}</strong>
            <small>Under maintenance</small>
          </article>
          <article className="hardware-kpi hardware-kpi--retired">
            <KpiIcon kind="retired" />
            <span>Retired</span>
            <strong>{counts.retired}</strong>
            <small>Retired / decommissioned</small>
          </article>
        </section>
        <section className="hardware-table-card">
          <div className="hardware-toolbar">
            <label className="hardware-search">
              <Search size={14} />
              <span className="sr-only">Search hardware assets</span>
              <input
                value={filters.search ?? ""}
                onChange={(event) => updateFilter("search", event.target.value)}
                placeholder="Search assets by name, serial, UID…"
              />
            </label>
            <label>
              <span className="sr-only">Hardware type filter</span>
              <select
                aria-label="Hardware type filter"
                value={filters.hardwareType ?? ""}
                onChange={(event) =>
                  updateFilter("hardwareType", event.target.value)
                }
              >
                <option value="">All Types</option>
                {hardwareTypes.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="sr-only">Status filter</span>
              <select
                aria-label="Status filter"
                value={filters.status ?? ""}
                onChange={(event) => updateFilter("status", event.target.value)}
              >
                <option value="">All Statuses</option>
                {statuses.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="sr-only">Property filter</span>
              <select
                aria-label="Property filter"
                value={filters.propertyId ?? ""}
                onChange={(event) =>
                  updateFilter("propertyId", event.target.value)
                }
              >
                <option value="">All Properties</option>
                {propertiesQuery.data?.items.map((property) => (
                  <option key={property.id} value={property.id}>
                    {property.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="hardware-filter-button"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <Filter size={13} /> Filters
              {activeFilterCount > 0 && <b>{activeFilterCount}</b>}
            </button>
          </div>
          {filtersOpen && (
            <div
              className="hardware-filter-panel"
              role="region"
              aria-label="Inventory filters"
            >
              <span>
                {activeFilterCount > 0
                  ? `${activeFilterCount} filter${activeFilterCount === 1 ? "" : "s"} applied`
                  : "No additional filters applied"}
              </span>
              <button
                type="button"
                onClick={() => {
                  setFilters({ page: 0, size: filters.size ?? 8 });
                  setFiltersOpen(false);
                }}
              >
                Clear all filters
              </button>
            </div>
          )}
          {rows.length === 0 ? (
            <div className="hardware-empty">
              <Package size={24} />
              <h2>No hardware assets yet</h2>
              <p>
                Use Add Hardware Asset to register the first physical unit. The
                empty state is backed by the real API.
              </p>
              <button type="button" onClick={() => setAddOpen(true)}>
                Add Hardware Asset
              </button>
            </div>
          ) : (
            <div className="hardware-table-wrap">
              <table>
                <caption className="sr-only">
                  Physical hardware inventory
                </caption>
                <thead>
                  <tr>
                    <th>Asset</th>
                    <th>Type</th>
                    <th>Model</th>
                    <th>Serial / UID</th>
                    <th>Status</th>
                    <th>Deployment</th>
                    <th>Controller</th>
                    <th>Firmware</th>
                    <th>Updated</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((asset) => (
                    <tr key={asset.id}>
                      <td>
                        <button
                          type="button"
                          className="hardware-asset-link"
                          onClick={() => setSelected(asset)}
                        >
                          <span
                            className={`hardware-thumb hardware-thumb--${asset.hardwareType.toLowerCase()}`}
                            aria-hidden="true"
                          />
                          <span>
                            <strong>{asset.assetName}</strong>
                            <small>{assetLabel(asset.hardwareType)}</small>
                          </span>
                        </button>
                      </td>
                      <td>{assetLabel(asset.hardwareType)}</td>
                      <td>{asset.model || "—"}</td>
                      <td>
                        <code>{asset.hardwareUid}</code>
                      </td>
                      <td>
                        <span
                          className={`hardware-status hardware-status--${asset.status.toLowerCase()}`}
                        >
                          {statusLabel(asset.status)}
                        </span>
                      </td>
                      <td>{asset.propertyName || "Unassigned"}</td>
                      <td>{asset.controllerName || "—"}</td>
                      <td>{asset.firmwareVersion || "—"}</td>
                      <td>{relativeTime(asset.updatedAt)}</td>
                      <td>
                        <button
                          type="button"
                          className="hardware-row-action"
                          aria-label={`Open ${asset.assetName} actions`}
                          onClick={() => setSelected(asset)}
                        >
                          <MoreHorizontal size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <HardwarePagination
            page={query.data?.page ?? filters.page ?? 0}
            totalPages={Math.max(1, query.data?.totalPages ?? 1)}
            totalElements={query.data?.totalElements ?? 0}
            size={query.data?.size ?? filters.size ?? 8}
            shown={rows.length}
            onPageChange={(page) =>
              setFilters((current) => ({ ...current, page }))
            }
            onSizeChange={(size) =>
              setFilters((current) => ({ ...current, page: 0, size }))
            }
          />
        </section>
        <AddHardwareDialog
          open={addOpen}
          onOpenChange={setAddOpen}
          onSaved={() => {
            void refresh();
          }}
        />
        <AddHardwareDialog
          open={Boolean(editing)}
          asset={editing}
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
          onSaved={(saved) => {
            setSelected(saved);
            setEditing(null);
            void refresh();
          }}
        />
        {selected && (
          <HardwareDetails
            asset={selected}
            onClose={() => setSelected(null)}
            onTransition={(status) =>
              transition.mutate({ id: selected.id, status })
            }
            onDelete={() => setDeleteAsset(selected)}
            onEdit={() => {
              setEditing(selected);
              setSelected(null);
            }}
            onViewController={() => {
              if (selected.propertyId)
                void navigate(
                  `/admin/housings/${selected.propertyId}/onboarding/controllers`,
                );
            }}
          />
        )}
        <ConfirmDialog
          open={Boolean(deleteAsset)}
          onOpenChange={(open) => {
            if (!open) setDeleteAsset(null);
          }}
          title="Delete hardware asset?"
          description={`Delete ${deleteAsset?.assetName ?? "this asset"} permanently. This is allowed only for an unassigned safe asset.`}
          onConfirm={() => deleteAsset && remove.mutate(deleteAsset.id)}
        />
      </div>
    </AdminShell>
  );
}
