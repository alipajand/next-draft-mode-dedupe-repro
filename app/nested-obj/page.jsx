import { createMetadata, createPage } from '../../lib/tree'
import { getPage } from '../../lib/strategies/nested-obj'

export const generateMetadata = createMetadata(getPage)
export default createPage('nested-obj', getPage)
