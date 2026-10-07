using UnityEngine;

public class UIManager : MonoBehaviour
{
    GameManagerScript gameManager;

    public void Init(GameManagerScript gameManagerScript)
    {
        gameManager = gameManagerScript;
    }
}
