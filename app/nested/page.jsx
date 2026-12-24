import { createMetadata, createPage } from '../../lib/tree'
import { getPage } from '../../lib/strategies/nested'

export const generateMetadata = createMetadata(getPage)
export default createPage('nested', getPage)
