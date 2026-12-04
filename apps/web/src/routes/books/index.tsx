import { AddExpenseCard } from "#/routes/books/-components/add-expense-card"
import { SortableBankAccountCards } from "#/routes/books/-components/sortable-bank-account-cards"
import { useSetBreadcrumbs } from "#/routes/books/-lib/breadcrumbs"
import { getBankAccountBalances } from "#/routes/books/-server/bank-account-balances.server.ts"
import { companySettingsQuery } from "#/routes/books/admin/company/-lib/company-queries.ts"
import { createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/books/")({
  loader: async ({ context: { queryClient } }) => {
    // The company settings fill the query cache (the sidebar title reads them);
    // the page itself only needs the balances.
    const [balances] = await Promise.all([
      getBankAccountBalances(),
      queryClient.ensureQueryData(companySettingsQuery),
    ])
    return balances
  },
  component: RouteComponent,
})

function RouteComponent() {
  useSetBreadcrumbs([{ title: "Dashboard" }])
  const bankAccounts = Route.useLoaderData()

  return (
    <>
      <h2 className="pb-7">Accounts Dashboard</h2>
      {/* The first group: shortcuts for adding things. */}
      <div className="flex w-full flex-col gap-5 pb-8 sm:flex-row sm:flex-wrap">
        <AddExpenseCard bankAccounts={bankAccounts} className="grow sm:max-w-md sm:basis-72" />
      </div>
      <fieldset className="rounded-lg border border-border px-5 pt-2 pb-5">
        <legend className="px-2 text-sm font-medium">Bank Accounts</legend>
        <SortableBankAccountCards bankAccounts={bankAccounts} />
      </fieldset>
    </>
  )
}
