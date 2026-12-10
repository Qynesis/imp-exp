/**
 * Barcodes (point 7). For a scanning desk use the `useScanDesk` hook (hooks/useScanDesk.ts), which
 * keeps the running count that the server checks each scan against.
 *
 *   POST /scan · GET /scans · POST /barcodes/new · POST /barcodes/labels
 */
import { api, listTags } from '../api'
import type { Label, LabelsBody, Page, ScanBody, ScanLogEntry, ScanMode, ScanResult } from '../types'

export const barcodeApi = api.injectEndpoints({
  endpoints: (b) => ({
    /** Checks one scan against its document. Never retried: a scan is logged each time it is sent. */
    scan: b.mutation<ScanResult, ScanBody>({
      query: (body) => ({ url: 'scan', method: 'POST', body }),
      invalidatesTags: [{ type: 'Scan', id: 'LIST' }],
    }),
    getScans: b.query<Page<ScanLogEntry>, { page?: number; size?: number; mode?: ScanMode; ref?: string } | void>({
      query: (params) => ({ url: 'scans', params: params ?? undefined }),
      providesTags: (r) => listTags('Scan', r?.items),
    }),
    /** The next free in-house EAN-13 – put it in the product form's barcode field. */
    newBarcode: b.mutation<{ barcode: string }, void>({
      query: () => ({ url: 'barcodes/new', method: 'POST' }),
    }),
    /** What to print on unit or carton labels. */
    labels: b.mutation<Label[], LabelsBody>({
      query: (body) => ({ url: 'barcodes/labels', method: 'POST', body }),
    }),
  }),
})

export const { useScanMutation, useGetScansQuery, useNewBarcodeMutation, useLabelsMutation } = barcodeApi
