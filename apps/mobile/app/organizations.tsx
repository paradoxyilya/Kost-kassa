import { useState } from "react";
import { router } from "expo-router";
import { useSession } from "../src/session";
import { useMsg } from "../src/messages";
import { Btn, Empty, ErrorText, List, Row, Screen } from "../src/ui";

export default function Organizations() {
  const s = useSession();
  const m = useMsg();
  const [error, setError] = useState<unknown>(null),
    [busy, setBusy] = useState(false);
  const orgs = s.me?.organizations ?? [];
  return (
    <Screen title={m("org.choose")} subtitle={s.me?.user.email} footer={<Btn title={m("org.signOut")} kind="secondary" icon="log-out-outline" onPress={() => void s.logout().catch(setError)} />}>
      <ErrorText error={error} />
      {orgs.length ? (
        <List>
          {orgs.map((o) => (
            <Row
              key={o.id}
              icon="storefront-outline"
              iconTone={o.id === s.me?.organization?.id ? "accent" : "plain"}
              title={o.name}
              onPress={async () => {
                if (busy) return;
                setBusy(true);
                try {
                  await s.switchOrganization(o.id);
                  router.replace("/(tabs)");
                } catch (e) {
                  setError(e);
                } finally {
                  setBusy(false);
                }
              }}
            />
          ))}
        </List>
      ) : (
        <Empty icon="business-outline" title={m("org.none")} />
      )}
    </Screen>
  );
}
