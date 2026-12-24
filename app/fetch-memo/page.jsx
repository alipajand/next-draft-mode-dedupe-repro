import { createMetadata, createPage } from '../../lib/tree'
import { getPage } from '../../lib/strategies/fetch-memo'

export const generateMetadata = createMetadata(getPage)
export default createPage('fetch-memo', getPage)
