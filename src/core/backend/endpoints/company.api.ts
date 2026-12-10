/**
 * The company profile.   GET /company (anyone signed in) · PATCH /company (admins)
 */
import { api } from '../api'
import type { Company, UpdateCompanyBody } from '../types'

export const companyApi = api.injectEndpoints({
  endpoints: (b) => ({
    getCompany: b.query<Company, void>({
      query: () => 'company',
      providesTags: ['Company'],
      keepUnusedDataFor: 600, // shown in headers and prints; rarely changes
    }),
    updateCompany: b.mutation<Company, UpdateCompanyBody>({
      query: (body) => ({ url: 'company', method: 'PATCH', body }),
      // the answer IS the new profile: write it into the cache instead of fetching again
      async onQueryStarted(_, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled
          dispatch(companyApi.util.upsertQueryData('getCompany', undefined, data))
        } catch {
          /* shown by the hook */
        }
      },
    }),
  }),
})

export const { useGetCompanyQuery, useUpdateCompanyMutation } = companyApi
