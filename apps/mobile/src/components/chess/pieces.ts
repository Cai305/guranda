import type { ImageSourcePropType } from 'react-native';

// key = colour + piece letter, e.g. "wn" is the white knight
export const PIECE_IMAGES: Record<string, ImageSourcePropType> = {
  wp: require('../../../assets/chess/pieces/wp.png'),
  wn: require('../../../assets/chess/pieces/wn.png'),
  wb: require('../../../assets/chess/pieces/wb.png'),
  wr: require('../../../assets/chess/pieces/wr.png'),
  wq: require('../../../assets/chess/pieces/wq.png'),
  wk: require('../../../assets/chess/pieces/wk.png'),
  bp: require('../../../assets/chess/pieces/bp.png'),
  bn: require('../../../assets/chess/pieces/bn.png'),
  bb: require('../../../assets/chess/pieces/bb.png'),
  br: require('../../../assets/chess/pieces/br.png'),
  bq: require('../../../assets/chess/pieces/bq.png'),
  bk: require('../../../assets/chess/pieces/bk.png'),
};
