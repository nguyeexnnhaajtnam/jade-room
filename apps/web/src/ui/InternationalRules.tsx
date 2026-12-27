import { faceInfo } from '../mahjong/tileFaces';
import { TileGlyph } from './TileGlyph';

export type InternationalRulesId = 'mcr' | 'riichi' | 'sbr';

const GUIDES = {
  mcr: {
    title: 'Mahjong Competition Rules',
    subtitle: 'Quốc Tiêu · MCR',
    setup: '4 người, 144 quân. Mỗi người nhận 13 quân, nhà cái có 14 quân và đánh trước. Hoa bù từ cuối tường.',
    play: 'Bốc rồi đánh một quân. Chỉ được Chow (ăn, 上) từ người liền trước. Có thể Pong (phỗng, 碰) hoặc Kong (cang, 槓) quân người khác đánh. Chow là ba số liên tiếp cùng chất.',
    win: 'Bài phải khớp một cấu trúc ù được công nhận và đạt ít nhất 8 điểm mẫu bài, chưa tính điểm hoa. Có 81 mẫu chấm điểm và quy tắc tránh tính lặp.',
    score: 'Ví dụ một bài hợp lệ đạt đúng 8 điểm: nếu ù quân đánh, người đánh trả 16, hai người khác mỗi người trả 8. Nếu tự bốc, ba người mỗi người trả 16.',
    example: 'Ba chất cùng có Chow 2–3–4 là Mixed Triple Chow (Tam Sắc Tam Đồng Thuận, 三色三同順). Hình minh họa một phần bài.',
    groups: [[1, 2, 3], [10, 11, 12], [19, 20, 21]],
    source: 'https://mahjong-europe.org/portal/index.php?Itemid=167&id=31&option=com_content&view=article',
    sourceLabel: 'EMA · đặc tả MCR',
  },
  riichi: {
    title: 'World Riichi Championship',
    subtitle: 'Mạt chược Nhật · WRC 2025',
    setup: '4 người, 136 quân, bỏ hoa và mùa. Tường chết có 14 quân, trong đó có quân chỉ báo dora và chỗ bốc bù sau kan.',
    play: 'Chi là ăn dây từ người liền trước, Pon là phỗng, Kan là cang. Khi bài còn kín và đang chờ ù, người đủ điều kiện có thể tuyên bố Riichi (Lập Trực, 立直) và đặt 1.000 điểm.',
    win: 'Ron là ù quân đánh, Tsumo (Tự Mô, 自摸) là tự bốc ù. Cần ít nhất một Yaku (mẫu bài hợp lệ). Dora cộng Han (Phiên, 翻) nhưng không phải Yaku. Khi Furiten, bạn vẫn có thể Tsumo nhưng không được Ron.',
    score: 'Điểm phụ thuộc han, fu, nhà cái và cách ù. Ron do người đánh trả; tsumo chia cho ba đối thủ theo vị trí nhà cái. Tiền cọc riichi và điểm thưởng ván nối được tính riêng.',
    example: 'Chỉ báo Dora là 3 Dots (Đồng) thì 4 Dots là Dora. Bài vẫn cần ít nhất một Yaku để ù.',
    groups: [[11], [12]],
    source: 'https://www.worldriichi.org/wrc-rules',
    sourceLabel: 'World Riichi Championship · luật 2025',
  },
  sbr: {
    title: 'Sichuan Bloody Rules',
    subtitle: 'Mạt chược Tứ Xuyên · SBR',
    setup: 'Chơi 4 người với 108 quân thuộc ba chất Characters (Vạn), Dots (Đồng) và Bamboo (Sách). Bỏ Gió, Tam Nguyên, Hoa và Mùa. Mỗi người chọn một chất phải bỏ, gọi là Định Khuyết (定缺).',
    play: 'Khi còn quân thuộc chất đã chọn, phải đánh chất đó trước. SBR cho phép Pong (phỗng) và Kong (cang). Bộ dây có thể tạo trong tay bằng quân tự bốc.',
    win: 'Bài ù phải sạch chất đã chọn. Người đã ù dừng tham gia ván, còn những người khác chơi tiếp. Ván kết thúc khi ba người đã ù hoặc tường hết.',
    score: 'Mẫu bài và cách ù quyết định khoản trả. Kong và trạng thái bài khi hết tường có các khoản xử lý riêng; xem đặc tả để tra các trường hợp đó.',
    example: 'Nếu chọn bỏ Bamboo (Sách), đánh hết quân chất đó trước. Bài ù chỉ còn Characters (Vạn) và Dots (Đồng).',
    groups: [[18, 23, 26], [1, 2, 3], [13, 13, 13]],
    source: 'https://www.sanbaiman.com/old_blogs/tools/rules/MIL-SBR.pdf',
    sourceLabel: 'Đặc tả thi đấu SBR của MIL',
  },
} as const;

export function RuleTileExample({ groups, caption }: { groups: readonly (readonly number[])[]; caption: string }) {
  return (
    <figure className="rule-tile-example">
      <div className="rule-tile-groups" aria-label={groups.map((group) => group.map((kind) => faceInfo(kind).name).join(', ')).join(' / ')} role="img">
        {groups.map((group, index) => (
          <span key={index} className="tiles-row">
            {group.map((kind, i) => <TileGlyph key={i} kind={kind} width={24} />)}
          </span>
        ))}
      </div>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

export function InternationalRules({ id }: { id: InternationalRulesId }) {
  const guide = GUIDES[id];
  return (
    <article className="rules-body">
      <h3>{guide.title}</h3>
      <p className="dim">{guide.subtitle} · Hướng dẫn tham khảo</p>
      <h4>Chuẩn bị</h4><p>{guide.setup}</p>
      <h4>Bốc, đánh và tranh quân</h4><p>{guide.play}</p>
      <h4>Điều kiện ù</h4><p>{guide.win}</p>
      <RuleTileExample groups={guide.groups} caption={guide.example} />
      <h4>Tính và trả điểm</h4><p>{guide.score}</p>
      <p><a href={guide.source} target="_blank" rel="noreferrer">{guide.sourceLabel}</a></p>
    </article>
  );
}
