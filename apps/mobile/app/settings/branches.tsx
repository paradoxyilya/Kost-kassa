/**
 * Филиалы, кассы и склады. Список филиалов → карточка филиала с его кассами и складами.
 * Формы — в нижних листах; удаление — с подтверждением. Лимиты тарифа и «закройте смену»
 * проверяет сервер, его ответ показывается как есть.
 */
import { useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { branchSchema, cashRegisterSchema, warehouseSchema } from "@kassa/shared";
import { useSession } from "../../src/session";
import { useMsg } from "../../src/messages";
import { useResource } from "../../src/hooks";
import { ApiError } from "../../src/core/api-client";
import { Badge, Btn, Busy, Card, Chips, Empty, ErrorText, Field, FieldError, IconBtn, List, Notice, Row, Screen, SectionLabel, Sheet, Txt } from "../../src/ui";

interface Branch {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  isActive: boolean;
  _count: { warehouses: number; cashRegisters: number; members: number };
}
interface Warehouse {
  id: string;
  name: string;
  branchId: string;
  deletedAt?: string | null;
}
interface Register {
  id: string;
  name: string;
  branchId: string;
  warehouseId: string;
  registrationNumber: string | null;
  serialNumber: string | null;
  isActive: boolean;
}
type Locations = { warehouses: Warehouse[]; registers: Register[] };

/** Ошибки zod/сервера → { поле: текст }. */
function fieldErrors(e: unknown): Record<string, string> | null {
  if (e instanceof ApiError && Object.keys(e.fields).length) return e.fields;
  return null;
}

export default function Branches() {
  const s = useSession(),
    m = useMsg();
  const can = s.can("settings.branch.manage");
  const branches = useResource<Branch[]>("/branches");
  const locations = useResource<Locations>("/locations", can);
  const [selected, setSelected] = useState<string | null>(null),
    [editing, setEditing] = useState<Branch | "new" | null>(null),
    [notice, setNotice] = useState("");
  const reload = async () => {
    await Promise.all([branches.reload(), locations.reload()]);
  };
  const branch = branches.data?.find((b) => b.id === selected);

  if (branch)
    return (
      <BranchDetail
        branch={branch}
        locations={locations.data}
        canDelete={(branches.data?.length ?? 0) > 1}
        reload={reload}
        onBack={() => setSelected(null)}
        onDeleted={() => {
          setSelected(null);
          setNotice("");
          void reload();
        }}
      />
    );

  return (
    <Screen
      title={m("br.title")}
      left={<IconBtn icon="chevron-back" label={s.t("common.back")} onPress={() => router.back()} />}
      footer={can ? <Btn title={m("br.add")} icon="add" onPress={() => setEditing("new")} /> : undefined}
    >
      {!can && <Notice tone="warn" icon="lock-closed-outline">{m("br.noRight")}</Notice>}
      {!!notice && <Notice tone="ok" icon="checkmark-circle">{notice}</Notice>}
      <ErrorText error={branches.error || locations.error} />
      {branches.loading && !branches.data && <Busy />}
      {!!branches.data?.length && (
        <List>
          {branches.data.map((b) => (
            <Row
              key={b.id}
              icon="storefront-outline"
              iconTone="accent"
              title={b.name}
              subtitle={`${b.address || m("br.noAddress")}\n${m("br.counts", { r: b._count.cashRegisters, w: b._count.warehouses })}`}
              onPress={can ? () => setSelected(b.id) : undefined}
            />
          ))}
        </List>
      )}
      <Txt faint size={13}>
        {m("br.limitHint")}
      </Txt>
      <BranchSheet
        branch={editing}
        onClose={() => setEditing(null)}
        onSaved={(created) => {
          setEditing(null);
          setNotice(created ? m("br.created") : m("set.saved"));
          void reload();
        }}
      />
    </Screen>
  );
}

function BranchDetail({ branch, locations, canDelete, reload, onBack, onDeleted }: { branch: Branch; locations: Locations | null; canDelete: boolean; reload: () => Promise<void>; onBack: () => void; onDeleted: () => void }) {
  const s = useSession(),
    m = useMsg();
  const [editBranch, setEditBranch] = useState(false),
    [register, setRegister] = useState<Register | "new" | null>(null),
    [warehouse, setWarehouse] = useState<Warehouse | "new" | null>(null),
    [confirm, setConfirm] = useState<{ text: string; run: () => Promise<void> } | null>(null),
    [error, setError] = useState<unknown>(null);
  const warehouses = (locations?.warehouses ?? []).filter((w) => w.branchId === branch.id && !w.deletedAt);
  const registers = (locations?.registers ?? []).filter((r) => r.branchId === branch.id);
  const whName = (id: string) => warehouses.find((w) => w.id === id)?.name ?? "";
  return (
    <Screen title={branch.name} subtitle={branch.address || m("br.noAddress")} left={<IconBtn icon="chevron-back" label={s.t("common.back")} onPress={onBack} />}>
      <ErrorText error={error} />
      <Card>
        <Row icon="storefront-outline" iconTone="accent" title={branch.name} subtitle={[branch.address, branch.phone].filter(Boolean).join(" · ") || m("br.noAddress")} onPress={() => setEditBranch(true)} />
      </Card>

      <SectionLabel>{m("br.registers")}</SectionLabel>
      {!locations ? (
        <Busy />
      ) : registers.length ? (
        <List>
          {registers.map((r) => (
            <Row
              key={r.id}
              icon="calculator-outline"
              iconTone="accent"
              title={r.name}
              subtitle={[whName(r.warehouseId), r.registrationNumber && m("br.rnmShort", { n: r.registrationNumber })].filter(Boolean).join(" · ")}
              right={!r.isActive ? <Badge text={m("br.inactive")} /> : undefined}
              onPress={() => setRegister(r)}
            />
          ))}
        </List>
      ) : (
        <Empty icon="calculator-outline" title={m("br.noRegisters")} />
      )}
      <Btn title={m("br.addRegister")} kind="secondary" icon="add" disabled={!warehouses.length} onPress={() => setRegister("new")} />

      <SectionLabel>{m("br.warehouses")}</SectionLabel>
      {!!warehouses.length && (
        <List>
          {warehouses.map((w) => (
            <Row key={w.id} icon="cube-outline" title={w.name} onPress={() => setWarehouse(w)} />
          ))}
        </List>
      )}
      <Btn title={m("br.addWarehouse")} kind="secondary" icon="add" onPress={() => setWarehouse("new")} />

      {canDelete && (
        <Btn
          title={m("br.delete")}
          kind="danger"
          icon="trash-outline"
          style={{ marginTop: 12 }}
          onPress={() =>
            setConfirm({
              text: m("br.deleteConfirm", { n: branch.name }),
              run: async () => {
                await s.client.request(`/branches/${branch.id}`, { method: "DELETE" });
                onDeleted();
              },
            })
          }
        />
      )}

      <BranchSheet
        branch={editBranch ? branch : null}
        onClose={() => setEditBranch(false)}
        onSaved={() => {
          setEditBranch(false);
          void reload();
        }}
      />
      <RegisterSheet
        register={register}
        branchId={branch.id}
        warehouses={warehouses}
        onClose={() => setRegister(null)}
        onSaved={() => {
          setRegister(null);
          void reload();
        }}
        onDelete={(r) =>
          setConfirm({
            text: m("br.deleteRegisterConfirm", { n: r.name }),
            run: async () => {
              await s.client.request(`/locations/registers/${r.id}`, { method: "DELETE" });
              setRegister(null);
              await reload();
            },
          })
        }
      />
      <WarehouseSheet
        warehouse={warehouse}
        branchId={branch.id}
        onClose={() => setWarehouse(null)}
        onSaved={() => {
          setWarehouse(null);
          void reload();
        }}
        onDelete={(w) =>
          setConfirm({
            text: m("br.deleteWarehouseConfirm", { n: w.name }),
            run: async () => {
              await s.client.request(`/locations/warehouses/${w.id}`, { method: "DELETE" });
              setWarehouse(null);
              await reload();
            },
          })
        }
      />
      <ConfirmSheet
        confirm={confirm}
        onClose={() => setConfirm(null)}
        onError={(e) => {
          setConfirm(null);
          setError(e);
        }}
      />
    </Screen>
  );
}

/** Подтверждение удаления: текст последствий и красная кнопка. */
function ConfirmSheet({ confirm, onClose, onError }: { confirm: { text: string; run: () => Promise<void> } | null; onClose: () => void; onError: (e: unknown) => void }) {
  const s = useSession(),
    m = useMsg();
  const [busy, setBusy] = useState(false);
  return (
    <Sheet
      open={!!confirm}
      onClose={onClose}
      footer={
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Btn title={s.t("common.cancel")} kind="secondary" style={{ flex: 1 }} onPress={onClose} />
          <Btn
            title={m("br.confirm")}
            kind="danger"
            icon="trash-outline"
            style={{ flex: 1 }}
            busy={busy}
            onPress={async () => {
              if (!confirm) return;
              setBusy(true);
              try {
                await confirm.run();
                onClose();
              } catch (e) {
                onError(e);
              } finally {
                setBusy(false);
              }
            }}
          />
        </View>
      }
    >
      <Notice tone="warn" icon="alert-circle">
        {confirm?.text ?? ""}
      </Notice>
    </Sheet>
  );
}

function BranchSheet({ branch, onClose, onSaved }: { branch: Branch | "new" | null; onClose: () => void; onSaved: (created: boolean) => void }) {
  const s = useSession(),
    m = useMsg();
  const isNew = branch === "new";
  const key = branch === null ? "" : isNew ? "new" : branch.id;
  const [state, setState] = useState<{ key: string; name: string; address: string; phone: string }>({ key: "", name: "", address: "", phone: "" });
  // Заполняем форму при открытии (другой филиал или «новый»).
  if (state.key !== key) setState({ key, name: isNew || !branch ? "" : branch.name, address: isNew || !branch ? "" : (branch.address ?? ""), phone: isNew || !branch ? "" : (branch.phone ?? "") });
  const [fields, setFields] = useState<Record<string, string>>({}),
    [error, setError] = useState<unknown>(null),
    [busy, setBusy] = useState(false);
  const save = async () => {
    setFields({});
    setError(null);
    const p = branchSchema.safeParse({ name: state.name, address: state.address.trim() || null, phone: state.phone.trim() || null });
    if (!p.success) return setFields(Object.fromEntries(p.error.issues.map((i) => [String(i.path[0]), i.message])));
    setBusy(true);
    try {
      if (isNew) await s.client.request("/branches", { body: p.data });
      else await s.client.request(`/branches/${(branch as Branch).id}`, { method: "PATCH", body: p.data });
      onSaved(isNew);
    } catch (e) {
      const f = fieldErrors(e);
      if (f) setFields(f);
      else setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={branch !== null} onClose={onClose} title={isNew ? m("br.add") : m("br.details")} footer={<Btn title={m("set.save")} busy={busy} disabled={!state.name.trim()} onPress={() => void save()} />}>
      <ErrorText error={error} />
      <Field inCard={false} label={m("br.name")} icon="storefront-outline" value={state.name} onChangeText={(name) => setState((v) => ({ ...v, name }))} maxLength={120} autoFocus={isNew} />
      <FieldError text={fields.name} />
      <Field inCard={false} label={m("br.address")} icon="location-outline" value={state.address} onChangeText={(address) => setState((v) => ({ ...v, address }))} maxLength={300} />
      <Field inCard={false} label={m("br.phone")} icon="call-outline" value={state.phone} onChangeText={(phone) => setState((v) => ({ ...v, phone }))} keyboardType="phone-pad" placeholder="+7 700 000 00 00" maxLength={20} />
      <FieldError text={fields.phone} />
    </Sheet>
  );
}

function RegisterSheet({ register, branchId, warehouses, onClose, onSaved, onDelete }: { register: Register | "new" | null; branchId: string; warehouses: Warehouse[]; onClose: () => void; onSaved: () => void; onDelete: (r: Register) => void }) {
  const s = useSession(),
    m = useMsg();
  const isNew = register === "new";
  const key = register === null ? "" : isNew ? "new" : register.id;
  const blank = { key, name: "", warehouseId: warehouses[0]?.id ?? "", rnm: "", serial: "" };
  const [state, setState] = useState(blank);
  if (state.key !== key) setState(register && !isNew ? { key, name: register.name, warehouseId: register.warehouseId, rnm: register.registrationNumber ?? "", serial: register.serialNumber ?? "" } : blank);
  const [fields, setFields] = useState<Record<string, string>>({}),
    [error, setError] = useState<unknown>(null),
    [busy, setBusy] = useState(false);
  const save = async () => {
    setFields({});
    setError(null);
    if (!state.name.trim()) return setFields({ name: m("br.nameRequired") });
    const p = cashRegisterSchema.safeParse({ name: state.name, branchId, warehouseId: state.warehouseId, registrationNumber: state.rnm.trim() || undefined, serialNumber: state.serial.trim() || undefined });
    if (!p.success) return setFields(Object.fromEntries(p.error.issues.map((i) => [String(i.path[0]), i.message])));
    setBusy(true);
    try {
      if (isNew) await s.client.request("/locations/registers", { body: p.data });
      else await s.client.request(`/locations/registers/${(register as Register).id}`, { method: "PATCH", body: p.data });
      onSaved();
    } catch (e) {
      const f = fieldErrors(e);
      if (f) setFields(f);
      else setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={register !== null}
      onClose={onClose}
      title={isNew ? m("br.addRegister") : m("br.register")}
      footer={
        <View style={{ gap: 8 }}>
          <Btn title={m("set.save")} busy={busy} disabled={!state.name.trim() || !state.warehouseId} onPress={() => void save()} />
          {!isNew && register && <Btn title={m("br.deleteRegister")} kind="ghost" icon="trash-outline" onPress={() => onDelete(register)} />}
        </View>
      }
    >
      <ErrorText error={error} />
      <Field inCard={false} label={m("br.registerName")} icon="calculator-outline" placeholder={m("br.registerNamePh")} value={state.name} onChangeText={(name) => setState((v) => ({ ...v, name }))} maxLength={120} autoFocus={isNew} />
      <FieldError text={fields.name} />
      <SectionLabel>{m("br.warehouse")}</SectionLabel>
      <Chips value={state.warehouseId} onChange={(warehouseId) => setState((v) => ({ ...v, warehouseId }))} items={warehouses.map((w) => ({ value: w.id, label: w.name }))} />
      <Txt faint size={13}>
        {m("br.warehouseHint")}
      </Txt>
      <Field inCard={false} label={m("br.rnm")} icon="document-text-outline" value={state.rnm} onChangeText={(rnm) => setState((v) => ({ ...v, rnm }))} maxLength={100} autoCapitalize="characters" />
      <Field inCard={false} label={m("br.serial")} icon="barcode-outline" value={state.serial} onChangeText={(serial) => setState((v) => ({ ...v, serial }))} maxLength={100} autoCapitalize="characters" />
      <Txt faint size={13}>
        {m("br.fiscalHint")}
      </Txt>
    </Sheet>
  );
}

function WarehouseSheet({ warehouse, branchId, onClose, onSaved, onDelete }: { warehouse: Warehouse | "new" | null; branchId: string; onClose: () => void; onSaved: () => void; onDelete: (w: Warehouse) => void }) {
  const s = useSession(),
    m = useMsg();
  const isNew = warehouse === "new";
  const key = warehouse === null ? "" : isNew ? "new" : warehouse.id;
  const [state, setState] = useState({ key: "", name: "" });
  if (state.key !== key) setState({ key, name: warehouse && !isNew ? warehouse.name : "" });
  const [fields, setFields] = useState<Record<string, string>>({}),
    [error, setError] = useState<unknown>(null),
    [busy, setBusy] = useState(false);
  const save = async () => {
    setFields({});
    setError(null);
    if (!state.name.trim()) return setFields({ name: m("br.nameRequired") });
    const p = warehouseSchema.safeParse({ name: state.name, branchId });
    if (!p.success) return setFields({ name: m("br.nameRequired") });
    setBusy(true);
    try {
      if (isNew) await s.client.request("/locations/warehouses", { body: p.data });
      else await s.client.request(`/locations/warehouses/${(warehouse as Warehouse).id}`, { method: "PATCH", body: p.data });
      onSaved();
    } catch (e) {
      const f = fieldErrors(e);
      if (f) setFields(f);
      else setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={warehouse !== null}
      onClose={onClose}
      title={isNew ? m("br.addWarehouse") : m("br.warehouseName")}
      footer={
        <View style={{ gap: 8 }}>
          <Btn title={m("set.save")} busy={busy} disabled={!state.name.trim()} onPress={() => void save()} />
          {!isNew && warehouse && <Btn title={m("br.deleteWarehouse")} kind="ghost" icon="trash-outline" onPress={() => onDelete(warehouse)} />}
        </View>
      }
    >
      <ErrorText error={error} />
      <Field inCard={false} label={m("br.warehouseName")} icon="cube-outline" placeholder={m("br.warehouseNamePh")} value={state.name} onChangeText={(name) => setState((v) => ({ ...v, name }))} maxLength={120} autoFocus={isNew} />
      <FieldError text={fields.name} />
    </Sheet>
  );
}
