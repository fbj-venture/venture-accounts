import { Avatar, AvatarFallback, AvatarImage } from "#/components/ui/avatar.tsx"
import { Button } from "#/components/ui/button.tsx"
import { Card, CardContent, CardHeader, CardTitle } from "#/components/ui/card.tsx"
import { Field, FieldDescription, FieldLabel } from "#/components/ui/field.tsx"
import { Input } from "#/components/ui/input.tsx"
import { useSetBreadcrumbs } from "#/routes/books/-lib/breadcrumbs.ts"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { CheckIcon, LinkIcon, SaveIcon, UserIcon } from "lucide-react"
import { useRef, useState } from "react"
import { authClient } from "#/lib/auth-client.ts"
import { PasskeysCard } from "./-lib/passkeys-card.tsx"
import { getGoogleLinkState, updateMyProfile } from "./-server/my-account.server.ts"

export const Route = createFileRoute("/books/my-account/")({
  loader: () => getGoogleLinkState(),
  component: RouteComponent,
})

const AVATAR_SIZE = 128

// Centre-crops the picked picture to a square and shrinks it to a small JPEG
// data URL, so what's stored stays a few kilobytes whatever the original.
async function toAvatarDataUrl(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const side = Math.min(img.naturalWidth, img.naturalHeight)
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = AVATAR_SIZE
    const context = canvas.getContext("2d")
    if (!context) {
      throw new Error("Couldn't process the image.")
    }
    context.drawImage(
      img,
      (img.naturalWidth - side) / 2,
      (img.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      AVATAR_SIZE,
      AVATAR_SIZE,
    )
    return canvas.toDataURL("image/jpeg", 0.85)
  } finally {
    URL.revokeObjectURL(url)
  }
}

function RouteComponent() {
  const router = useRouter()
  const { user } = Route.useRouteContext()
  const google = Route.useLoaderData()
  const [linking, setLinking] = useState(false)
  const [linkError, setLinkError] = useState<string | null>(null)
  useSetBreadcrumbs([{ title: "Dashboard", url: "/books" }, { title: "My Account" }])

  const fileInput = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(user.name)
  const [image, setImage] = useState<string | null>(user.image ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const canSave =
    !busy && name.trim() !== "" && (name.trim() !== user.name || image !== (user.image ?? null))

  async function pickAvatar(file: File | undefined) {
    if (!file) {
      return
    }
    setError(null)
    try {
      setImage(await toAvatarDataUrl(file))
      setSaved(false)
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "That file couldn't be used as a picture.",
      )
    }
  }

  // Sends the browser to Google; it comes back to this page once linked.
  async function linkGoogle() {
    setLinking(true)
    setLinkError(null)
    const { error: failure } = await authClient.linkSocial({
      provider: "google",
      callbackURL: "/books/my-account",
      errorCallbackURL: "/books/my-account",
    })
    if (failure) {
      setLinkError(failure.message ?? "Couldn't start the Google sign-in.")
      setLinking(false)
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!canSave) {
      return
    }
    setBusy(true)
    setError(null)
    try {
      await updateMyProfile({ data: { name: name.trim(), image } })
      setName(name.trim())
      setSaved(true)
      // Re-reads the session so the sidebar shows the new name and avatar.
      await router.invalidate()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't save your details.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <h2 className="pb-2">My Account</h2>
      <Card className="mt-4 max-w-lg">
        <CardHeader>
          <CardTitle>Personal details</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4" onSubmit={save}>
            <div className="flex items-center gap-4">
              <Avatar className="size-20">
                <AvatarImage src={image ?? undefined} alt={name} />
                <AvatarFallback>
                  <UserIcon className="size-8" />
                </AvatarFallback>
              </Avatar>
              <div className="flex gap-2">
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (event) => {
                    await pickAvatar(event.target.files?.[0])
                    event.target.value = ""
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                >
                  {image ? "Change avatar" : "Set avatar"}
                </Button>
                {image ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setImage(null)
                      setSaved(false)
                    }}
                  >
                    Remove
                  </Button>
                ) : null}
              </div>
            </div>
            <Field>
              <FieldLabel htmlFor="my-name">Name</FieldLabel>
              <Input
                id="my-name"
                value={name}
                onChange={(event) => {
                  setName(event.target.value)
                  setSaved(false)
                }}
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="my-email">Email</FieldLabel>
              <Input id="my-email" value={user.email} disabled />
              <FieldDescription>
                Your email is your login, so it can't be changed here.
              </FieldDescription>
            </Field>
            {error ? (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            ) : null}
            {saved ? <p className="text-sm text-muted-foreground">Saved.</p> : null}
            <div>
              <Button type="submit" disabled={!canSave}>
                <SaveIcon />
                {busy ? "Saving..." : "Save"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      <PasskeysCard />
      {google.available ? (
        <Card className="mt-4 max-w-lg">
          <CardHeader>
            <CardTitle>Sign-in methods</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {google.linked ? (
              <p className="flex items-center gap-2 text-sm">
                <CheckIcon className="size-4" />
                Google is linked. You can sign in with it.
              </p>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  Link a Google account to sign in without a password. Its email address doesn't
                  have to match this account's.
                </p>
                <div>
                  <Button type="button" variant="outline" disabled={linking} onClick={linkGoogle}>
                    <LinkIcon />
                    {linking ? "Redirecting..." : "Link Google account"}
                  </Button>
                </div>
              </>
            )}
            {linkError ? (
              <p className="text-sm text-destructive" role="alert">
                {linkError}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </>
  )
}
