/**
 * Products, stock and categories.
 *
 *   GET/POST /products · GET/PATCH /products/:id · GET /products/:id/stock-moves
 *   POST /products/:id/{archive,restore} · POST /stock/adjust · GET/POST /categories
 */
import { api, listTags } from '../api'
import type {
  AdjustStockBody, AdjustStockResult, Category, Page, PageParams, Product, ProductBody, ProductListParams, StockMove,
} from '../types'

export const productsApi = api.injectEndpoints({
  endpoints: (b) => ({
    getProducts: b.query<Page<Product>, ProductListParams | void>({
      query: (params) => ({ url: 'products', params: params ?? undefined }),
      providesTags: (r) => listTags('Product', r?.items),
    }),
    getProduct: b.query<Product, string>({
      query: (id) => `products/${id}`,
      providesTags: (_r, _e, id) => [{ type: 'Product', id }],
    }),
    getStockMoves: b.query<Page<StockMove>, { id: string } & Pick<PageParams, 'page' | 'size'>>({
      query: ({ id, ...params }) => ({ url: `products/${id}/stock-moves`, params }),
      providesTags: (_r, _e, { id }) => [{ type: 'StockMove', id }],
    }),
    createProduct: b.mutation<Product, ProductBody>({
      query: (body) => ({ url: 'products', method: 'POST', body }),
      invalidatesTags: [{ type: 'Product', id: 'LIST' }],
    }),
    updateProduct: b.mutation<Product, { id: string; body: Partial<ProductBody> }>({
      query: ({ id, body }) => ({ url: `products/${id}`, method: 'PATCH', body }),
      // the answer is the saved product: put it in the cache now, refresh the lists in the background
      async onQueryStarted({ id }, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled
          dispatch(productsApi.util.upsertQueryData('getProduct', id, data))
        } catch {
          /* shown by the hook */
        }
      },
      invalidatesTags: [{ type: 'Product', id: 'LIST' }],
    }),
    archiveProduct: b.mutation<Product, string>({
      query: (id) => ({ url: `products/${id}/archive`, method: 'POST' }),
      invalidatesTags: (_r, _e, id) => [{ type: 'Product', id }, { type: 'Product', id: 'LIST' }],
    }),
    restoreProduct: b.mutation<Product, string>({
      query: (id) => ({ url: `products/${id}/restore`, method: 'POST' }),
      invalidatesTags: (_r, _e, id) => [{ type: 'Product', id }, { type: 'Product', id: 'LIST' }],
    }),
    /** + or − stock with a reason. The new stock is written into the cached product at once. */
    adjustStock: b.mutation<AdjustStockResult, AdjustStockBody>({
      query: (body) => ({ url: 'stock/adjust', method: 'POST', body }),
      async onQueryStarted({ productId }, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled
          dispatch(
            productsApi.util.updateQueryData('getProduct', productId, (p) => {
              p.stock = data.stock
            }),
          )
        } catch {
          /* shown by the hook */
        }
      },
      invalidatesTags: (_r, _e, { productId }) => [{ type: 'StockMove', id: productId }, { type: 'Product', id: 'LIST' }],
    }),

    getCategories: b.query<Category[], void>({
      query: () => 'categories',
      providesTags: (r) => listTags('Category', r),
      keepUnusedDataFor: 600,
    }),
    createCategory: b.mutation<Category, { name: string; parentId?: string | null }>({
      query: (body) => ({ url: 'categories', method: 'POST', body }),
      invalidatesTags: [{ type: 'Category', id: 'LIST' }],
    }),
  }),
})

export const {
  useGetProductsQuery,
  useGetProductQuery,
  useGetStockMovesQuery,
  useCreateProductMutation,
  useUpdateProductMutation,
  useArchiveProductMutation,
  useRestoreProductMutation,
  useAdjustStockMutation,
  useGetCategoriesQuery,
  useCreateCategoryMutation,
  usePrefetch: useProductsPrefetch,
} = productsApi
