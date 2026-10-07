using UnityEngine;

public class ButtonGamePhaseManager : MonoBehaviour
{
    GameManagerScript gameManager;

    public void Init(GameManagerScript gameManagerScript)
    {
        gameManager = gameManagerScript;
    }
}
