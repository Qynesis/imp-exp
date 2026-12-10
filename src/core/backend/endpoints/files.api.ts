/**
 * Receipts and slips (point 8).
 *
 *   POST /files · GET /files/:id/link · DELETE /files?id= · POST /attachments/{attach,detach}
 *
 * Upload with `prepareUpload(file)` (utils/files.ts) first: it shrinks photos and checks the size.
 * To open a file use `downloadFile()` – the bytes need the session token, so a plain <a href> won't do.
 */
import { api } from '../api'
import type { Tag } from '../api'
import type { AttachBody, AttachTarget, FileLink, Ok, StoredFile, UploadBody } from '../types'

/** Which cached data shows the attachments of each kind of payment. */
const TARGET_TAG: Partial<Record<AttachTarget, Tag>> = {
  expense: 'Expense',
  expenseEntry: 'ExpenseAccount',
}

const afterAttachChange = (body: AttachBody) => {
  const tag = TARGET_TAG[body.target]
  return tag ? [{ type: tag, id: body.id }, { type: tag, id: 'LIST' }] : []
}

export const filesApi = api.injectEndpoints({
  endpoints: (b) => ({
    uploadFile: b.mutation<StoredFile, UploadBody>({
      query: (body) => ({ url: 'files', method: 'POST', body }),
    }),
    /** A short-lived direct link (Cloudinary). Cached 4 minutes – it expires after 5. */
    getFileLink: b.query<FileLink, string>({
      query: (id) => `files/${id}/link`,
      keepUnusedDataFor: 240,
      providesTags: (_r, _e, id) => [{ type: 'File', id }],
    }),
    /** Only while the file is not on a saved payment (then detach instead). */
    deleteFile: b.mutation<Ok, string>({
      query: (id) => ({ url: 'files', method: 'DELETE', params: { id } }),
      invalidatesTags: (_r, _e, id) => [{ type: 'File', id }],
    }),
    attachFile: b.mutation<{ attachments: StoredFile[] }, AttachBody>({
      query: (body) => ({ url: 'attachments/attach', method: 'POST', body }),
      invalidatesTags: (_r, _e, body) => afterAttachChange(body),
    }),
    /** The stored file is kept for the audit trail. */
    detachFile: b.mutation<{ attachments: StoredFile[] }, AttachBody>({
      query: (body) => ({ url: 'attachments/detach', method: 'POST', body }),
      invalidatesTags: (_r, _e, body) => afterAttachChange(body),
    }),
  }),
})

export const {
  useUploadFileMutation,
  useGetFileLinkQuery,
  useLazyGetFileLinkQuery,
  useDeleteFileMutation,
  useAttachFileMutation,
  useDetachFileMutation,
} = filesApi
