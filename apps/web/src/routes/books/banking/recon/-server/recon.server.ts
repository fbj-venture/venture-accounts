import { requireUser } from "#/lib/require-user.server.ts"
import {
  account,
  bank,
  bankAccount,
  bankUpload,
  db,
  journalAttachment,
  recon,
  withCreate,
  withUpdate,
} from "@app/db/direct"
import { getFileUrl } from "@app/storage"
import { createServerFn } from "@tanstack/react-start"
import { and, asc, count, desc, eq, gt, isNotNull, ne, notExists, notLike } from "drizzle-orm"

import {
  applyReconSelection,
  listReconLines,
  resolveReconSetup,
} from "./internal/recon-queries.server.ts"

// Keep ALL database code inside handlers or the helpers they call - see
// transactions/-server/transactions.functions.ts for why.

export type ReconForm = Awaited<ReturnType<typeof getReconForm>>

// What the reconciliation form starts with for a bank account: the open
// (not yet balanced) reconciliation if there is one, otherwise a fresh one.
export const getReconForm = createServerFn({ method: "GET" })
  .validator((bankAccountId: number) => bankAccountId)
  .handler(async ({ data: bankAccountId }) => {
    await requireUser()
    const { openRecon, openingBalance, openingBalanceLocked, previousStatementDate } =
      await resolveReconSetup(bankAccountId)
    // The statement the open reconciliation is linked to, if any.
    let upload: UploadSummary | null = null
    if (openRecon?.bankUploadId) {
      const [row] = await db
        .select({
          id: bankUpload.id,
          description: bankUpload.description,
          uploadedAt: bankUpload.createdAt,
          statementDate: bankUpload.statementDate,
        })
        .from(bankUpload)
        .where(eq(bankUpload.id, openRecon.bankUploadId))
      upload = row ?? null
    }

    // For a new reconciliation, the next statement to reconcile: the earliest
    // unlinked statement ending after the previous one. It gives the form its
    // date (and statement) to start from. A Transaction History PDF ("ad-hoc")
    // can end on any day, so it is never the suggestion.
    let suggestedUpload: UploadSummary | null = null
    if (!openRecon) {
      const [row] = await db
        .select({
          id: bankUpload.id,
          description: bankUpload.description,
          uploadedAt: bankUpload.createdAt,
          statementDate: bankUpload.statementDate,
        })
        .from(bankUpload)
        .where(
          and(
            eq(bankUpload.bankId, bankAccountId),
            eq(bankUpload.category, "statement"),
            notLike(bankUpload.fileUrl, "%/ad-hoc/%"),
            previousStatementDate ? gt(bankUpload.statementDate, previousStatementDate) : undefined,
            notExists(
              db.select({ one: recon.id }).from(recon).where(eq(recon.bankUploadId, bankUpload.id)),
            ),
          ),
        )
        .orderBy(asc(bankUpload.statementDate), asc(bankUpload.id))
        .limit(1)
      suggestedUpload = row ?? null
    }
    return {
      suggestedUpload,
      reconId: openRecon?.id ?? null,
      openingBalance,
      openingBalanceLocked,
      previousStatementDate,
      closingBalance: openRecon?.closingBallance ?? null,
      // yyyy-MM-dd, as stored.
      statementDate: openRecon?.statementDate ?? null,
      upload,
    }
  })

export type UploadSummary = {
  id: number
  description: string
  uploadedAt: Date
  /** The day the statement ends, "yyyy-MM-dd". */
  statementDate: string
}

// The bank account's uploads that no reconciliation is linked to yet,
// newest first.
export const listUnlinkedUploads = createServerFn({ method: "GET" })
  .validator((bankAccountId: number) => bankAccountId)
  .handler(async ({ data: bankAccountId }) => {
    await requireUser()
    return db
      .select({
        id: bankUpload.id,
        description: bankUpload.description,
        path: bankUpload.fileUrl,
        uploadedAt: bankUpload.createdAt,
        statementDate: bankUpload.statementDate,
      })
      .from(bankUpload)
      .where(
        and(
          eq(bankUpload.bankId, bankAccountId),
          notExists(
            db.select({ one: recon.id }).from(recon).where(eq(recon.bankUploadId, bankUpload.id)),
          ),
        ),
      )
      .orderBy(desc(bankUpload.createdAt), desc(bankUpload.id))
  })

export type ReconHistoryItem = Awaited<ReturnType<typeof listReconHistory>>[number]

// A bank account's balanced reconciliations, most recent first.
export const listReconHistory = createServerFn({ method: "GET" })
  .validator((bankAccountId: number) => bankAccountId)
  .handler(async ({ data: bankAccountId }) => {
    await requireUser()
    const rows = await db
      .select({
        id: recon.id,
        statementDate: recon.statementDate,
        openingBalance: recon.openingBallance,
        closingBalance: recon.closingBallance,
        ballancedAt: recon.ballancedAt,
        uploadId: bankUpload.id,
        uploadDescription: bankUpload.description,
      })
      .from(recon)
      .leftJoin(bankUpload, eq(bankUpload.id, recon.bankUploadId))
      .where(and(eq(recon.bankAccountId, bankAccountId), isNotNull(recon.ballancedAt)))
      .orderBy(desc(recon.statementDate), desc(recon.id))
    return rows.map(({ ballancedAt, ...row }) => ({
      ...row,
      balancedAt: ballancedAt!.toISOString(),
    }))
  })

// Links a reconciliation to an uploaded statement, or - with null - unlinks it.
export const setReconUpload = createServerFn({ method: "POST" })
  .validator((data: { reconId: number; bankUploadId: number | null }) => data)
  .handler(async ({ data }) => {
    const { id: userId } = await requireUser()
    const [row] = await db
      .select({ bankAccountId: recon.bankAccountId })
      .from(recon)
      .where(eq(recon.id, data.reconId))
    if (!row) {
      throw new Error("Reconciliation not found.")
    }
    if (data.bankUploadId !== null) {
      const [upload] = await db
        .select({ id: bankUpload.id })
        .from(bankUpload)
        .where(
          and(
            eq(bankUpload.id, data.bankUploadId),
            eq(bankUpload.bankId, row.bankAccountId),
            notExists(
              db
                .select({ one: recon.id })
                .from(recon)
                .where(and(eq(recon.bankUploadId, bankUpload.id), ne(recon.id, data.reconId))),
            ),
          ),
        )
      if (!upload) {
        throw new Error(
          "That upload can't be linked - it may already be linked to another reconciliation.",
        )
      }
    }
    await db
      .update(recon)
      .set(withUpdate(userId, { bankUploadId: data.bankUploadId }))
      .where(eq(recon.id, data.reconId))
  })

type SaveReconInput = {
  bankAccountId: number
  /** Ignored when the opening balance is locked - the server decides it. */
  openingBalance: number | null
  closingBalance: number
  /** yyyy-MM-dd */
  statementDate: string
  /** The uploaded statement this reconciliation is linked to, if any. */
  bankUploadId: number | null
}

export const saveRecon = createServerFn({ method: "POST" })
  .validator((data: SaveReconInput) => data)
  .handler(async ({ data }) => {
    const { id: userId } = await requireUser()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.statementDate)) {
      throw new Error("Statement date is not a valid date.")
    }
    if (!Number.isFinite(data.closingBalance)) {
      throw new Error("Closing balance is not a number.")
    }

    // Never trust the client for a locked opening balance.
    const { openRecon, openingBalance, openingBalanceLocked, previousStatementDate } =
      await resolveReconSetup(data.bankAccountId)
    // Statements run one after another, each opening where the last closed, so
    // this one must end after the previous one. (Without this, the same
    // statement could be reconciled twice - the second time with no lines.)
    // "yyyy-MM-dd" strings compare correctly as text.
    if (previousStatementDate !== null && data.statementDate <= previousStatementDate) {
      throw new Error(
        `The statement date must be after the previous statement's date (${previousStatementDate}).`,
      )
    }
    const opening = openingBalanceLocked ? openingBalance : data.openingBalance
    if (opening === null || !Number.isFinite(opening)) {
      throw new Error("Opening balance is required.")
    }

    if (data.bankUploadId !== null) {
      // Must be this account's upload, and not linked to another reconciliation.
      const [upload] = await db
        .select({ id: bankUpload.id })
        .from(bankUpload)
        .where(
          and(
            eq(bankUpload.id, data.bankUploadId),
            eq(bankUpload.bankId, data.bankAccountId),
            notExists(
              db
                .select({ one: recon.id })
                .from(recon)
                .where(
                  and(
                    eq(recon.bankUploadId, bankUpload.id),
                    openRecon ? ne(recon.id, openRecon.id) : undefined,
                  ),
                ),
            ),
          ),
        )
      if (!upload) {
        throw new Error(
          "That upload can't be linked - it may already be linked to another reconciliation.",
        )
      }
    }

    const values = {
      openingBallance: opening,
      closingBallance: data.closingBalance,
      statementDate: data.statementDate,
      bankUploadId: data.bankUploadId,
    }
    if (openRecon) {
      await db.update(recon).set(withUpdate(userId, values)).where(eq(recon.id, openRecon.id))
      return { reconId: openRecon.id }
    }
    const [created] = await db
      .insert(recon)
      .values(withCreate(userId, { bankAccountId: data.bankAccountId, ...values }))
      .returning({ id: recon.id })
    return { reconId: created!.id }
  })

export type ReconDetails = NonNullable<Awaited<ReturnType<typeof getReconDetails>>>

// Everything the reconciliation page shows for one reconciliation: its bank
// account, the statement figures and the lines it lists - see listReconLines.
export const getReconDetails = createServerFn({ method: "GET" })
  .validator((reconId: number) => reconId)
  .handler(async ({ data: reconId }) => {
    await requireUser()
    const [row] = await db
      .select({
        id: recon.id,
        bankAccountId: recon.bankAccountId,
        openingBalance: recon.openingBallance,
        closingBalance: recon.closingBallance,
        statementDate: recon.statementDate,
        ballancedAt: recon.ballancedAt,
        bankUploadId: recon.bankUploadId,
        name: account.name,
        description: account.description,
        bankName: bank.name,
        bankLogo: bank.logo,
        accountNumber: bankAccount.accountNumber,
      })
      .from(recon)
      .innerJoin(bankAccount, eq(bankAccount.id, recon.bankAccountId))
      .innerJoin(account, eq(account.id, bankAccount.id))
      .leftJoin(bank, eq(bank.id, bankAccount.bankId))
      .where(eq(recon.id, reconId))
    if (!row) {
      return null
    }

    const transactions = await listReconLines(db, {
      id: row.id,
      bankAccountId: row.bankAccountId,
      statementDate: row.statementDate,
      isBalanced: row.ballancedAt !== null,
    })

    // Uploaded statements of this account no reconciliation is linked to yet -
    // the screen warns about balancing without one while some are waiting.
    const [{ unlinked }] = await db
      .select({ unlinked: count() })
      .from(bankUpload)
      .where(
        and(
          eq(bankUpload.bankId, row.bankAccountId),
          notExists(
            db.select({ one: recon.id }).from(recon).where(eq(recon.bankUploadId, bankUpload.id)),
          ),
        ),
      )

    return {
      recon: {
        id: row.id,
        hasUpload: row.bankUploadId !== null,
        unlinkedUploadCount: unlinked,
        openingBalance: row.openingBalance,
        closingBalance: row.closingBalance,
        statementDate: row.statementDate,
        isBalanced: row.ballancedAt !== null,
      },
      bankAccount: {
        id: row.bankAccountId,
        name: row.name,
        description: row.description,
        bankName: row.bankName,
        bankLogo: row.bankLogo,
        accountNumber: row.accountNumber,
      },
      transactions,
    }
  })

type ReconSelection = { reconId: number; includedLineIds: number[] }

async function loadOpenRecon(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  reconId: number,
) {
  const [row] = await tx
    .select({
      id: recon.id,
      bankAccountId: recon.bankAccountId,
      statementDate: recon.statementDate,
      openingBalance: recon.openingBallance,
      closingBalance: recon.closingBallance,
      ballancedAt: recon.ballancedAt,
    })
    .from(recon)
    .where(eq(recon.id, reconId))
    .for("update")
  if (!row) {
    throw new Error("Reconciliation not found.")
  }
  if (row.ballancedAt) {
    throw new Error("This reconciliation is already balanced.")
  }
  return { ...row, isBalanced: false }
}

// Saves which transactions are ticked off: they become reconciled and are
// linked to this reconciliation; lines it held before that are no longer
// ticked are released. Nothing else about the reconciliation changes.
export const saveReconLines = createServerFn({ method: "POST" })
  .validator((data: ReconSelection) => data)
  .handler(async ({ data }) => {
    const { id: userId } = await requireUser()
    await db.transaction(async (tx) => {
      const row = await loadOpenRecon(tx, data.reconId)
      await applyReconSelection(tx, row, data.includedLineIds, userId)
    })
  })

// Saves the ticks as above, then - only if the opening balance plus the
// ticked lines equals the closing balance, checked here rather than trusted
// from the browser - marks the reconciliation balanced.
export const markReconBalanced = createServerFn({ method: "POST" })
  .validator((data: ReconSelection) => data)
  .handler(async ({ data }) => {
    const { id: userId } = await requireUser()
    await db.transaction(async (tx) => {
      const row = await loadOpenRecon(tx, data.reconId)
      const linesCents = await applyReconSelection(tx, row, data.includedLineIds, userId)
      const totalCents = Math.round(row.openingBalance * 100) + linesCents
      if (totalCents !== Math.round(row.closingBalance * 100)) {
        throw new Error(
          `The running total (${totalCents / 100}) doesn't equal the closing balance (${row.closingBalance}) - nothing was saved.`,
        )
      }
      await tx
        .update(recon)
        .set(withUpdate(userId, { ballancedAt: new Date() }))
        .where(eq(recon.id, row.id))
    })
  })

// A temporary download link for a receipt kept with a transaction. The bucket
// is private, so links are only made on request, for signed-in users, and
// expire after a few minutes.
export const getReceiptUrl = createServerFn({ method: "POST" })
  .validator((attachmentId: number) => attachmentId)
  .handler(async ({ data: attachmentId }) => {
    await requireUser()
    const [attachment] = await db
      .select({ fileKey: journalAttachment.fileKey })
      .from(journalAttachment)
      .where(eq(journalAttachment.id, attachmentId))
    if (!attachment) {
      throw new Error("Receipt not found.")
    }
    return { url: await getFileUrl(attachment.fileKey) }
  })
