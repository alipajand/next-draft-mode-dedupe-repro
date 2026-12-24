import { createMetadata, createPage } from '../../lib/tree'
import { getPage } from '../../lib/strategies/split'

export const generateMetadata = createMetadata(getPage)
export default createPage('split', getPage)
