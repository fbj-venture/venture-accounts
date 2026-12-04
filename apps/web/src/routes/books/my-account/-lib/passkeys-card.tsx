import { Button } from "#/components/ui/button.tsx"
import { Card, CardContent, CardHeader, CardTitle } from "#/components/ui/card.tsx"
import { authClient } from "#/lib/auth-client.ts"
import { RecoveryCodesStep } from "#/routes/second-factor/-lib/recovery-codes-step.tsx"
import { KeyRoundIcon, PlusIcon, RefreshCwIcon, Trash2Icon } from "lucide-react"
import { useEffect, useState } from "react"

type Key = { id: string; name?: string | null; createdAt: string | Date }

// Lets a fully signed-in user (passkey or recovery code) add a passkey - e.g. a
// new one after losing the old - remove one, or replace their recovery codes.
// The server only allows this once the session has passed the second factor.
export function PasskeysCard() {
  const [keys, setKeys] = useState<Key[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)

  async function load() {
    const { data } = await authClient.$fetch<Key[]>("/passkey/list-user-passkeys", {
      method: "GET",
    })
    setKeys(data ?? [])
  }

  useEffect(() => {
    void load()
  }, [])

  async function run(action: () => Promise<string | null>) {
    setBusy(true)
    setError(null)
    const problem = await action()
    if (problem) {
      setError(problem)
    }
    setBusy(false)
  }

  const add = () =>
    run(async () => {
      const { error: addError } = await authClient.passkey.addPasskey({
        name: `Passkey added ${new Date().toISOString().slice(0, 10)}`,
      })
      if (addError) {
        return addError.message ?? "The passkey couldn't be created."
      }
      await load()
      return null
    })

  const remove = (id: string) =>
    run(async () => {
      const { error: removeError } = await authClient.$fetch("/passkey/delete-passkey", {
        method: "POST",
        body: { id },
      })
      if (removeError) {
        return removeError.message ?? "The passkey couldn't be removed."
      }
      await load()
      return null
    })

  const newCodes = () =>
    run(async () => {
      const { data, error: codesError } = await authClient.$fetch<{ codes: string[] }>(
        "/second-factor/recovery-codes",
        { method: "POST", body: {} },
      )
      if (codesError || !data) {
        return codesError?.message ?? "The recovery codes couldn't be created."
      }
      setCodes(data.codes)
      return null
    })

  return (
    <Card className="mt-4 max-w-lg">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRoundIcon className="size-5" /> Passkeys and recovery codes
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {codes ? (
          <RecoveryCodesStep
            codes={codes}
            email=""
            busy={false}
            onContinue={() => setCodes(null)}
          />
        ) : (
          <>
            <ul className="grid gap-2 text-sm">
              {keys?.length === 0 ? <li className="text-muted-foreground">No passkeys.</li> : null}
              {keys?.map((key) => (
                <li key={key.id} className="flex items-center justify-between gap-2">
                  <span>
                    {key.name || "Passkey"}{" "}
                    <span className="text-muted-foreground">
                      (added {new Date(key.createdAt).toLocaleDateString()})
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || keys.length <= 1}
                    title={keys.length <= 1 ? "Add another passkey before removing this one" : ""}
                    onClick={() => remove(key.id)}
                  >
                    <Trash2Icon /> Remove
                  </Button>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={add} disabled={busy}>
                <PlusIcon /> {busy ? "Waiting..." : "Add a passkey"}
              </Button>
              <Button type="button" variant="outline" onClick={newCodes} disabled={busy}>
                <RefreshCwIcon /> New recovery codes
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              Lost your passkey? Add a new one here, then remove the old one. New recovery codes
              replace all the old ones.
            </p>
          </>
        )}
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
