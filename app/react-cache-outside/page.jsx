import { createMetadata, createPage } from '../../lib/tree'
import { getPage } from '../../lib/strategies/react-cache-outside'

export const generateMetadata = createMetadata(getPage)
export default createPage('react-cache-outside', getPage)
