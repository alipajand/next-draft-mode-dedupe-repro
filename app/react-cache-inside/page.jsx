import { createMetadata, createPage } from '../../lib/tree'
import { getPage } from '../../lib/strategies/react-cache-inside'

export const generateMetadata = createMetadata(getPage)
export default createPage('react-cache-inside', getPage)
