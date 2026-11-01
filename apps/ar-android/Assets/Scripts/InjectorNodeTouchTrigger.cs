using UnityEngine;
using UnityEngine.EventSystems;

/// <summary>
/// 4ノードレールの各ノードにアタッチし、タッチ押下・解放イベントを ResonanceInjectorPresenter へ中継する
/// マルチタッチ（複数指の同時押下）に完全対応
/// </summary>
public class InjectorNodeTouchTrigger : MonoBehaviour, IPointerDownHandler, IPointerUpHandler, IPointerExitHandler
{
    public int channelIndex;
    public ResonanceInjectorPresenter presenter;

    public void OnPointerDown(PointerEventData eventData)
    {
        if (presenter != null)
        {
            presenter.OnNodePointerDown(channelIndex);
        }
    }

    public void OnPointerUp(PointerEventData eventData)
    {
        if (presenter != null)
        {
            presenter.OnNodePointerUp(channelIndex);
        }
    }

    public void OnPointerExit(PointerEventData eventData)
    {
        if (presenter != null)
        {
            presenter.OnNodePointerUp(channelIndex);
        }
    }
}
