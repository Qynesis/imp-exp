import { BrandLoader } from '@/ui/BrandLoader'

/** Full-screen wait while the session is checked or a page downloads: the animated Star Bangla logo. */
export const Splash = ({ text }: { text?: string }) => (
  <div className="bl-screen" aria-busy="true"><BrandLoader label={text || 'Loading…'} /></div>
)

/** While a screen downloads: the shape of a page, so nothing jumps when it arrives. */
export const PageLoading = () => (
  <div className="page-loading" aria-busy="true" role="status" aria-label="Loading this screen">
    <div className="skel skel-title" />
    <div className="skel-row">{[0, 1, 2, 3].map((i) => <div key={i} className="skel skel-stat" />)}</div>
    <div className="skel skel-card" />
  </div>
)
