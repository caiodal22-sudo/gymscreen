import { ImageSlide } from "./ImageSlide";
import { SlideExtras } from "./SlideExtras";
import { AnnouncementSlide, PromotionSlide, QrSlide, QuoteSlide } from "./TextSlides";
import type { SlideProps } from "./types";
import { VideoSlide } from "./VideoSlide";
import { YouTubeSlide } from "./YouTubeSlide";

export function Slide(props: SlideProps) {
  return (
    <>
      <SlideBody {...props} />
      <SlideExtras item={props.item} />
    </>
  );
}

function SlideBody(props: SlideProps) {
  switch (props.item.type) {
    case "image":
      return <ImageSlide {...props} />;
    case "video":
      return <VideoSlide {...props} />;
    case "youtube":
      return <YouTubeSlide {...props} />;
    case "announcement":
      return <AnnouncementSlide {...props} />;
    case "promotion":
      return <PromotionSlide {...props} />;
    case "quote":
      return <QuoteSlide {...props} />;
    case "qrcode":
      return <QrSlide {...props} />;
    default:
      return null;
  }
}
