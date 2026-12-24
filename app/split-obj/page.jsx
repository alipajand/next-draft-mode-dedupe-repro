import { createMetadata, createPage } from '../../lib/tree'
import { getPage } from '../../lib/strategies/split-obj'

export const generateMetadata = createMetadata(getPage)
export default createPage('split-obj', getPage)
